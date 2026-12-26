import { recipeIndex } from "./recipes.js";
import { createGallery } from "./builder-gallery.js";
import {
  buildHash,
  equipIconHtml,
  equipmentDisplay,
  equipmentHash,
  esc,
  foldText,
  itemDisplay,
  jobIconHtml,
  loadBuilder,
  loadCraft,
  loadEquipment,
  loadServerPack,
  starLabel,
  toast,
} from "./store.js";

import {
  CUSTOM_GEAR_ID, EMBLEM_STAT_DEFS, ELEMENT_RESISTS, JOB_ORDER, SLOT_BY_KEY, clampInt,
  createBuildModel, emptyEmblemState, normalizeCustomGear, normalizeEmblem, repeatsInnate,
} from "./builder-model.js";
import { decodeBuild, decodeBuildAny, encodeBuild, encodeBuildCompressed } from "./builder-codec.js";
import {
  PUBLISHED_KEY, STORAGE_KEY, loadLastAuthor, loadPublishedMap, loadSavedBuilds, readSavedBuilds,
  sameSavedBuild, saveLastAuthor, writePublishedEntry, writeSavedBuild,
} from "./builder-storage.js";

// Preserve the public helpers used by existing callers.
export { decodeBuild, encodeBuild, packBuildV2, unpackBuildV2 } from "./builder-codec.js";
export { writeSavedBuild } from "./builder-storage.js";

const LEFT_SLOT_KEYS = ["main", "head", "body", "arms", "legs", "underwear", "legwear", "mantle"];
const RIGHT_SLOT_TRACK = ["sub", null, null, "jewelry1", "jewelry2", "jewelry3", "jewelry4", "emblem"];
const ROLLABLE_SLOTS = new Set(["accessory", "jewelry1", "jewelry2", "jewelry3", "jewelry4"]);
const PHYS_LABELS = { Slash: "斬", Strike: "打", Pierce: "突", Blunt: "打", Shot: "射" };
const ELEM_LABELS = { Fire: "火", Ice: "冰", Thunder: "雷", Holy: "聖", Dark: "暗" };

function weightTierLabel(w) {
  if (w <= 0) return "無負重";
  if (w < 250) return "非常輕";
  if (w < 420) return "輕";
  if (w < 620) return "普通";
  if (w < 820) return "稍重";
  return "重";
}

const CREST_COLORS = [
  "#9aa1ad", "#e6e8ec", "#e07070", "#7fb2ff", "#57c08a",
  "#e0b153", "#c886ff", "#ff9d66", "#5bd3d3", "#ff7db8",
];

const CUSTOM_PARAM_LABELS = { STAT_CRIT: "暴擊" };

function starText(q) {
  if (q === 5) return "★★★★+";
  return starLabel(q);
}

export async function renderBuilderView(root, meta, serverKey, query, navigate, routeSignal) {
  const srvInfo = meta.servers?.[serverKey];
  if (!srvInfo) {
    navigate("#/");
    return;
  }

  const [equipment, builder, pack, craft] = await Promise.all([
    loadEquipment(),
    loadBuilder(),
    loadServerPack(serverKey),
    loadCraft(serverKey),
  ]);
  if (!root.isConnected) return;

  const { products, upgrades, craftRefTag, gradeRefTag } = recipeIndex(craft, serverKey);
  const recipeHref = (id) => {
    const tab = products.has(id) ? "craft" : upgrades.has(id) ? "gradeup" : "";
    return tab ? buildHash(`/s/${serverKey}/craft`, { open: id, tab }) : "";
  };
  const srvItemSources = pack.itemSources?.items || {};

  let decoded = null;
  let activePublished = null;
  const pubId = query.get("pub");
  const shortId = query.get("id");
  if (pubId) {
    const viewKey = `ddon.pubview.${serverKey}:${pubId}`;
    let shouldCountView = false;
    try {
      shouldCountView = !sessionStorage.getItem(viewKey);
    } catch {
      shouldCountView = false;
    }
    try {
      const url = `/api/gallery/${encodeURIComponent(serverKey)}/${encodeURIComponent(pubId)}${shouldCountView ? "?view=1" : ""}`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(5000),
      });
      if (!root.isConnected) return;
      if (res.ok) {
        const payload = await res.json();
        if (payload?.ok && payload.code) {
          decoded = await decodeBuildAny(payload.code);
          if (decoded) {
            if (shouldCountView) {
              try { sessionStorage.setItem(viewKey, "1"); } catch {}
            }
            activePublished = {
              id: String(payload.id || pubId),
              server: serverKey,
              meta: payload.meta || null,
            };
          }
        }
      }
    } catch {
      // fall through to toast below
    }
    if (!root.isConnected) return;
    if (!decoded) {
      toast("线上配装不存在或已被作者下架，已打开空白配装", true);
    }
  } else if (shortId) {
    try {
      const res = await fetch(`/api/build/${encodeURIComponent(shortId)}`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!root.isConnected) return;
      if (res.ok) {
        const payload = await res.json();
        if (payload?.ok && payload.code) {
          if (payload.server !== serverKey && Object.hasOwn(meta.servers, payload.server)) {
            if (root.isConnected) navigate(buildHash(`/s/${payload.server}/builder`, { id: shortId }));
            return;
          }
          decoded = await decodeBuildAny(payload.code);
        }
      }
    } catch {
      // fall through to toast below
    }
    if (!root.isConnected) return;
    if (!decoded) {
      toast("短链接不存在或暂不可用，已打开空白配装", true);
    }
  } else if (query.get("b")) {
    decoded = await decodeBuildAny(query.get("b"));
    if (!root.isConnected) return;
    if (!decoded) toast("无法解析分享链接，已打开空白配装", true);
  }
  const state = decoded || {
    name: "",
    job: JOB_ORDER.includes(query.get("job")) ? query.get("job") : "high_scepter",
    costCap: 63,
    gear: {},
    skills: [],
    abilities: [],
    emblem: emptyEmblemState(),
  };
  if (!state.emblem) state.emblem = emptyEmblemState();
  if (typeof state.name !== "string") state.name = "";
  const {
    jobLabels, paramLabels, crestParamLabels, equipBySlot, jobsWithSub, rollOptions, rollOptionByKey,
    crestIndex, abilityIndex, currentEmblemItem, defaultIconForSlot, slotItemDisplay, tierStats, resolveSlot, abilityCost, computeTotals,
  } = createBuildModel(state, meta, serverKey, equipment, builder);
  let mainTab = "equip"; // "equip" | "resist" | "skills" | "sources" | "gallery"
  let selectedSlot = "main";
  let activeLocalBuild = null;
  let publishedMap = loadPublishedMap();
  let activeModal = null;
  const jobDrafts = new Map();
  const cloneDraft = (v) => JSON.parse(JSON.stringify(v));

  let galleryItems = null; // null = not loaded yet
  let galleryLoading = false;
  let galleryError = "";
  let updateGallery = null;

  function savedOptions(list) {
    return '<option value="">读取本地方案 (' + list.length + ')…</option>' + list.map((b) =>
      `<option value="${esc(b.name)}" ${b.name === activeLocalBuild?.name && sameSavedBuild(b, activeLocalBuild) ? "selected" : ""}>${esc(b.name)} (${esc(jobLabels[b.data.job] || b.data.job)})</option>`
    ).join("");
  }

  function refreshSavedBuildControls() {
    const select = root.querySelector("#bLoadSel");
    const deleteButton = root.querySelector("#bDelSavedBtn");
    if (!select || !deleteButton) return;
    const list = loadSavedBuilds();
    select.innerHTML = savedOptions(list);
    deleteButton.hidden = !list.length;
  }

  function showStorageError(action, error) {
    const reason = error?.name === "QuotaExceededError" ? "浏览器本地存储空间不足" : "无法读写浏览器本地存储";
    toast(`${action}方案失败：${reason}，当前配装仍保留`, true);
  }

  function readForAction(action) {
    try {
      return readSavedBuilds();
    } catch (error) {
      showStorageError(action, error);
      return null;
    }
  }

  async function persistSavedBuild(action, expected, replacement) {
    try {
      const status = await writeSavedBuild(expected, replacement);
      if (status === "ok") return true;
      if (!root.isConnected) return false;
      if (status === "duplicate") {
        toast(`已存在同名方案「${replacement.name}」，请换一个名字`, true);
      } else {
        toast(`无法${action}：方案已在另一标签页改动，请重新读取或另存为新方案`, true);
      }
    } catch (error) {
      if (root.isConnected) showStorageError(action, error);
    }
    refreshSavedBuildControls();
    return false;
  }

  const pubKey = (srv, id) => `${srv}:${id}`;
  const getPublishedToken = (srv, id) => publishedMap[pubKey(srv, id)]?.editToken || "";
  const gallery = createGallery({
    serverKey, serverLabel: srvInfo.label, charMap: meta.charMap, jobLabels,
    owns: id => Boolean(getPublishedToken(serverKey, id)),
  });

  // Preserve access to a newly issued key even if the browser refuses a write.
  const unsavedKeys = new Set();
  async function setPublishedEntry(id, entry) {
    const key = pubKey(serverKey, id);
    try {
      const stored = await writePublishedEntry(key, entry);
      unsavedKeys.delete(key);
      for (const other of unsavedKeys) stored[other] = publishedMap[other];
      publishedMap = stored;
      return true;
    } catch {
      if (entry) {
        publishedMap[key] = entry;
        unsavedKeys.add(key);
      } else {
        delete publishedMap[key];
        unsavedKeys.delete(key);
      }
      return false;
    }
  }

  async function fetchGalleryList(force = false) {
    if (galleryLoading) {
      if (!updateGallery) render();
      return;
    }
    if (!force && galleryItems !== null) return;
    galleryLoading = true;
    galleryError = "";
    if (updateGallery) updateGallery(galleryItems, true, "");
    else render();
    try {
      const res = await fetch(`/api/gallery?server=${encodeURIComponent(serverKey)}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      const payload = await res.json().catch(() => null);
      if (routeSignal?.aborted || !root.isConnected) return;
      if (res.status === 503 || payload?.configured === false) {
        galleryError = "线上配装广场暂未绑定云端 KV（BUILDS）。";
        galleryItems = [];
      } else if (!res.ok || !payload?.ok) {
        galleryError = payload?.error ? `加载失败：${payload.error}` : `加载失败（HTTP ${res.status}）`;
        galleryItems = [];
      } else {
        galleryItems = Array.isArray(payload.items) ? payload.items : [];
      }
    } catch (err) {
      if (routeSignal?.aborted || !root.isConnected) return;
      galleryError = `网络错误：${err?.message || err}`;
      galleryItems = [];
    } finally {
      galleryLoading = false;
      if (!routeSignal?.aborted && root.isConnected) {
        const total = root.querySelector("#bGalTotal");
        if (total) {
          total.textContent = String(galleryItems.length);
          updateGallery?.(galleryItems, false, galleryError);
        }
      }
    }
  }

  function buildPublicUrl(id) {
    return `${location.origin}${location.pathname}${buildHash(`/s/${serverKey}/builder`, { pub: id })}`;
  }

  async function copyTextWithPrompt(text, okMsg, promptLabel) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg);
    } catch {
      window.prompt(promptLabel, text);
    }
  }

  function openTokenRevealModal(title, id, token, isNew = false) {
    const pubUrl = buildPublicUrl(id);
    openModal(
      title,
      `<div style="display:flex;flex-direction:column;gap:10px">
        ${isNew
          ? `<div class="tag ok" style="align-self:flex-start">✅ 发布成功！仅你凭下方「作者管理密钥」可更新或下架此方案，其他玩家无法篡改</div>`
          : `<div class="cardSub">凭此密钥可在其他设备认领并更新/下架该方案，请勿泄露给他人。</div>`}
        <label class="customGearField full">
          <span>🌐 广场直达分享链接</span>
          <div class="searchRow" style="margin:0">
            <input class="searchInput" readonly value="${esc(pubUrl)}" data-rev-url>
            <button type="button" class="primary" data-copy-rev-url>复制链接</button>
          </div>
        </label>
        <label class="customGearField full">
          <span>🔑 作者管理密钥（${unsavedKeys.has(pubKey(serverKey, id)) ? "浏览器无法保存，请立即复制备份" : "已保存在当前浏览器"}）</span>
          <div class="searchRow" style="margin:0">
            <input class="searchInput" readonly value="${esc(token)}" data-rev-tok style="font-family:monospace">
            <button type="button" data-copy-rev-tok>复制密钥</button>
          </div>
        </label>
        <div class="cardSub">提示：换电脑或清理浏览器缓存后，打开该链接点「我是作者（认领）」并粘贴此密钥即可恢复编辑/下架权限。</div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px">
          <button type="button" data-goto-gallery>前往配装广场</button>
          <button type="button" class="primary" data-close-modal>完成</button>
        </div>
      </div>`,
      (body) => {
        body.querySelector("[data-copy-rev-url]")?.addEventListener("click", () => {
          copyTextWithPrompt(pubUrl, "已复制广场分享链接", "复制以下广场分享链接：");
        });
        body.querySelector("[data-copy-rev-tok]")?.addEventListener("click", () => {
          copyTextWithPrompt(token, "已复制作者管理密钥，请妥善保管", "复制以下作者管理密钥：");
        });
        body.querySelector("[data-goto-gallery]")?.addEventListener("click", () => {
          closeModal();
          mainTab = "gallery";
          fetchGalleryList(true);
        });
      }
    );
  }

  function openClaimTokenModal(id) {
    openModal(
      "🔑 认领线上方案（验证作者管理密钥）",
      `<form class="customGearForm" data-claim-form>
        <div class="cardSub" style="margin-bottom:8px">如果你是该方案的原作者（在另一台设备或清理过缓存），请粘贴发布时保存的 32 位作者管理密钥：</div>
        <label class="customGearField full">
          <span>作者管理密钥（editToken）</span>
          <input name="token" type="password" autocomplete="off" required maxlength="32" placeholder="粘贴发布时获取的密钥…" style="font-family:monospace">
        </label>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
          <button type="button" data-close-modal>取消</button>
          <button type="submit" class="primary">保存并认领</button>
        </div>
      </form>`,
      (body) => {
        const form = body.querySelector("[data-claim-form]");
        const inp = form.querySelector('input[name="token"]');
        form.addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const token = String(new FormData(form).get("token") || "").trim();
          if (!/^[A-Za-z0-9_-]{32}$/.test(token)) {
            toast("请填写完整的 32 位作者管理密钥", true);
            return;
          }
          const submit = form.querySelector('button[type="submit"]');
          if (submit.disabled) return;
          submit.disabled = true;
          try {
            const res = await fetch(`/api/gallery/${encodeURIComponent(serverKey)}/${encodeURIComponent(id)}?verify=1`, {
              headers: { "x-build-token": token }, cache: "no-store", signal: AbortSignal.timeout(8000),
            });
            const result = await res.json().catch(() => null);
            if (!form.isConnected) return;
            if (!res.ok || result?.verified !== true || result.id !== id || result.server !== serverKey) {
              toast(res.status === 403 ? "作者密钥不匹配，未保存" : "暂时无法验证，未保存密钥", true);
              return;
            }
            const saved = await setPublishedEntry(id, {
              id, server: serverKey, editToken: token,
              name: activePublished?.meta?.n || state.name || "",
              author: activePublished?.meta?.a || "",
              note: activePublished?.meta?.d || "",
            });
            if (!form.isConnected) return;
            closeModal();
            toast(saved ? "作者密钥已验证并保存在本机" : "密钥已验证，浏览器无法保存，请自行备份", !saved);
            render();
          } catch {
            if (form.isConnected) toast("暂时无法验证，未保存密钥", true);
          } finally {
            submit.disabled = false;
          }
        });
        inp?.focus();
      }
    );
  }

  async function unpublishBuild(id, name) {
    const token = getPublishedToken(serverKey, id);
    if (!token) {
      toast("本机没有该方案的作者密钥，无法下架", true);
      return;
    }
    if (!window.confirm(`确定要从「${srvInfo.label}」配装广场下架「${name || id}」吗？下架后其他玩家将无法通过广场访问。`)) {
      return;
    }
    try {
      const res = await fetch(`/api/gallery/${encodeURIComponent(serverKey)}/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "x-build-token": token },
        signal: AbortSignal.timeout(8000),
      });
      const payload = await res.json().catch(() => null);
      if (res.status === 403 || res.status === 401) {
        toast("作者密钥校验失败，无权下架该方案", true);
        return;
      }
      if (!res.ok && res.status !== 404) {
        toast(`下架失败：${payload?.error || `HTTP ${res.status}`}`, true);
        return;
      }
      await setPublishedEntry(id, null);
      if (!root.isConnected) return;
      if (activePublished?.id === id) {
        activePublished = null;
        history.replaceState(null, "", buildHash(`/s/${serverKey}/builder`));
      }
      galleryItems = (galleryItems || []).filter((it) => it.id !== id);
      toast(`已下架「${name || id}」`);
      render();
    } catch (err) {
      toast(`下架失败：${err?.message || err}`, true);
    }
  }

  function openPublishModal(defaultUpdate = false) {
    const totals = computeTotals();
    const jobName = jobLabels[state.job] || state.job;
    const myPubId = activePublished?.server === serverKey ? activePublished.id : "";
    const myToken = myPubId ? getPublishedToken(serverKey, myPubId) : "";
    const canUpdate = Boolean(myPubId && myToken);
    const localRec = canUpdate ? publishedMap[pubKey(serverKey, myPubId)] : null;
    const defName = (canUpdate && (activePublished?.meta?.n || localRec?.name)) || state.name || `${jobName} IR${totals.avgIr || 0}`;
    const defAuthor = (canUpdate && (activePublished?.meta?.a || localRec?.author)) || loadLastAuthor();
    const defNote = (canUpdate && (activePublished?.meta?.d || localRec?.note)) || "";
    const mainEq = resolveSlot("main");
    const mainName = mainEq && !mainEq.unavailable ? slotItemDisplay(mainEq.item, mainEq.tier).label : "";
    const skillCount = state.skills.slice(0, 8).filter(Boolean).length;
    const gearCount = totals.usedGearList.length;

    openModal(
      canUpdate && defaultUpdate ? "☁️ 更新已发布的线上方案" : "☁️ 发布配装到线上广场",
      `<form class="customGearForm" data-pub-form>
        ${canUpdate
          ? `<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:10px;padding:8px 10px;border:1px solid #2e4a3d;border-radius:8px;background:#13201b;font-size:12.5px">
              <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer">
                <input type="radio" name="pubMode" value="update" ${defaultUpdate ? "checked" : ""}>
                <span>更新原方案（保留原链接 <code>${esc(myPubId)}</code>）</span>
              </label>
              <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer">
                <input type="radio" name="pubMode" value="new" ${defaultUpdate ? "" : "checked"}>
                <span>另发布为一套全新方案</span>
              </label>
            </div>`
          : activePublished
            ? `<div style="margin-bottom:10px;padding:8px 10px;border:1px solid #5c4b2c;border-radius:8px;background:#201b12;font-size:12px;color:#f3d296">
                🔒 你正在参考他人发布的方案「${esc(activePublished.meta?.n || activePublished.id)}」，本次发布将创建属于你的全新方案，<b>不会修改原作者的发布</b>。
              </div>`
            : `<div class="cardSub" style="margin-bottom:8px">发布至「${esc(srvInfo.label)}」配装广场后，系统会生成专属作者管理密钥；其他玩家只能查看或另存副本，绝无法修改/删除你的方案。</div>`}
        <div class="customGearGrid">
          <label class="customGearField full">
            <span>方案标题（必填，1~40 字）</span>
            <input name="name" maxlength="40" required value="${esc(defName)}" placeholder="如：魔法劍士·聖屬終局配裝">
          </label>
          <label class="customGearField">
            <span>作者昵称（选填）</span>
            <input name="author" maxlength="24" value="${esc(defAuthor)}" placeholder="留空显示匿名">
          </label>
          <div class="customGearField">
            <span>当前摘要（自动生成）</span>
            <div style="padding:6px 8px;border:1px solid #2b303c;border-radius:7px;background:#11141b;font-size:12px;color:var(--fg)">
              ${esc(jobName)} · IR.${totals.avgIr || 0} · ${gearCount}件 · ${skillCount}技 · ${state.abilities.length}能力
            </div>
          </div>
          <label class="customGearField full">
            <span>玩法说明 / 配装备注（选填，最多 120 字）</span>
            <input name="note" maxlength="120" value="${esc(defNote)}" placeholder="如：主堆聖吸與龍族特攻，適合黑咒/極限副本">
          </label>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
          <button type="button" data-close-modal>取消</button>
          <button type="submit" class="primary" data-pub-submit>${canUpdate && defaultUpdate ? "保存并更新" : "确认发布"}</button>
        </div>
      </form>`,
      (body) => {
        const form = body.querySelector("[data-pub-form]");
        const submitBtn = form.querySelector("[data-pub-submit]");
        form.addEventListener("change", () => {
          const mode = form.querySelector('input[name="pubMode"]:checked')?.value || "new";
          if (submitBtn) submitBtn.textContent = mode === "update" ? "保存并更新" : "确认发布";
        });
        form.addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const fd = new FormData(form);
          const name = String(fd.get("name") || "").trim().slice(0, 40);
          const author = String(fd.get("author") || "").trim().slice(0, 24);
          const note = String(fd.get("note") || "").trim().slice(0, 120);
          const mode = canUpdate ? String(fd.get("pubMode") || "new") : "new";
          if (!name) {
            toast("请填写方案标题", true);
            return;
          }
          if (submitBtn) submitBtn.disabled = true;
          try {
            state.name = name;
            saveLastAuthor(author);
            const code = await encodeBuildCompressed(state);
            if (!root.isConnected) return;
            const bodyObj = {
              server: serverKey,
              code,
              name,
              author,
              note,
              job: state.job,
              ir: totals.avgIr || 0,
              gearCount,
              skillCount,
              abilityCount: state.abilities.length,
              mainName: mainName.slice(0, 30),
            };
            if (mode === "update" && canUpdate) {
              const res = await fetch(`/api/gallery/${encodeURIComponent(serverKey)}/${encodeURIComponent(myPubId)}`, {
                method: "PUT",
                headers: {
                  "content-type": "application/json",
                  "x-build-token": myToken,
                },
                body: JSON.stringify(bodyObj),
                signal: AbortSignal.timeout(8000),
              });
              const payload = await res.json().catch(() => null);
              if (res.status === 403 || res.status === 401) {
                toast("作者密钥校验失败，无法更新原方案（可选择另发为新方案）", true);
                return;
              }
              if (!res.ok || !payload?.ok) {
                toast(`更新失败：${payload?.error || `HTTP ${res.status}`}`, true);
                return;
              }
              activePublished = { id: myPubId, server: serverKey, meta: payload.meta };
              await setPublishedEntry(myPubId, { id: myPubId, server: serverKey, editToken: myToken, name, author, note });
              if (!root.isConnected) return;
              galleryItems = null;
              closeModal();
              toast(`已同步更新线上方案「${name}」`);
              render();
              return;
            }
            const res = await fetch("/api/gallery", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(bodyObj),
              signal: AbortSignal.timeout(8000),
            });
            const payload = await res.json().catch(() => null);
            if (res.status === 503 || payload?.configured === false) {
              toast("线上配装广场暂未绑定云端 KV，请先使用「复制分享链接」", true);
              return;
            }
            if (!res.ok || !payload?.ok || !payload.id || !payload.editToken) {
              toast(`发布失败：${payload?.error || `HTTP ${res.status}`}`, true);
              return;
            }
            const newId = String(payload.id);
            await setPublishedEntry(newId, { id: newId, server: serverKey, editToken: payload.editToken, name, author, note });
            if (!root.isConnected) return;
            activePublished = { id: newId, server: serverKey, meta: payload.meta };
            galleryItems = null;
            history.replaceState(null, "", buildHash(`/s/${serverKey}/builder`, { pub: newId }));
            render();
            openTokenRevealModal("🎉 配装已发布到线上广场", newId, payload.editToken, true);
          } catch (err) {
            toast(`发布失败：${err?.message || err}`, true);
          } finally {
            if (submitBtn) submitBtn.disabled = false;
          }
        });
      }
    );
  }

  function itemSourcesSummary(itemId) {
    const id = String(itemId);
    const srcs = srvItemSources[id] || [];
    const tags = new Set();
    for (const s of srcs) {
      if (s.k === "drop") tags.add("掉落");
      else if (s.k === "gather") tags.add("采集");
      else if (s.k === "shop") tags.add("商店");
      else if (s.k === "exchange") tags.add("兑换");
    }
    if (products.has(id)) tags.add("合成" + craftRefTag);
    if (upgrades.has(id)) tags.add("强化" + gradeRefTag);
    return [...tags];
  }

  function switchJob(nextJob) {
    if (state.job === nextJob) return;
    const prevJob = state.job;
    const prevLabel = jobLabels[prevJob] || prevJob;
    const nextLabel = jobLabels[nextJob] || nextJob;
    const hasGear = Object.values(state.gear).some((g) => g?.id);
    const hasSkills = state.skills.slice(0, 8).some(Boolean);
    const hasEmblem = Object.keys(state.emblem?.stats || {}).length > 0 || (state.emblem?.gems || []).some(Boolean);
    if (hasGear || hasSkills || hasEmblem) {
      jobDrafts.set(prevJob, {
        gear: cloneDraft(state.gear),
        skills: state.skills.slice(0, 8),
        emblem: cloneDraft(state.emblem),
      });
    } else {
      jobDrafts.delete(prevJob);
    }

    state.job = nextJob;
    selectedSlot = "main";
    const restored = jobDrafts.get(nextJob);
    if (restored) {
      state.gear = cloneDraft(restored.gear || {});
      state.skills = Array.isArray(restored.skills) ? restored.skills.slice(0, 8) : [];
      state.emblem = restored.emblem ? normalizeEmblem(restored.emblem) : emptyEmblemState();
      const gCnt = Object.values(state.gear).filter((g) => g?.id).length;
      const sCnt = state.skills.slice(0, 8).filter(Boolean).length;
      if (gCnt || sCnt) {
        toast(`已切換至「${nextLabel}」，已自動恢復 ${gCnt} 件裝備與 ${sCnt} 個技能`);
      } else {
        toast(`已切換至「${nextLabel}」，已自動恢復徽章石配置`);
      }
    } else {
      state.gear = {};
      state.skills = [];
      state.emblem = emptyEmblemState();
      if (hasGear || hasSkills || hasEmblem) {
        toast(`已切換至「${nextLabel}」並清空裝備與技能（已暫存「${prevLabel}」，切回即可自動恢復）`);
      }
    }
    render();
  }

  function openModal(title, bodyHtml, onMount) {
    closeModal();
    if (!root.isConnected) return;
    const overlay = document.createElement("div");
    overlay.className = "builderModalOverlay";
    overlay.innerHTML = `
      <div class="builderModal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="builderModalHead">
          <b>${esc(title)}</b>
          <span class="spacer"></span>
          <button type="button" data-close-modal>关闭 (Esc)</button>
        </div>
        <div class="builderModalBody">${bodyHtml}</div>
      </div>`;
    overlay.addEventListener("click", (ev) => {
      if (ev.target === overlay || ev.target.closest("[data-close-modal]")) closeModal();
    });
    const onKey = (ev) => {
      if (ev.key === "Escape") closeModal();
    };
    document.addEventListener("keydown", onKey);
    activeModal = { overlay, onKey };
    document.body.appendChild(overlay);
    onMount(overlay.querySelector(".builderModalBody"));
  }

  function closeModal() {
    if (!activeModal) return;
    document.removeEventListener("keydown", activeModal.onKey);
    activeModal.overlay.remove();
    activeModal = null;
  }

  const pickerList = '<div class="builderPickerList" data-m-list></div>';
  const countedList = `<div class="cardSub" data-m-status style="margin-bottom:6px"></div>
      ${pickerList}`;
  const pagedList = `${countedList}
      <div style="margin-top:8px;text-align:center" data-m-more></div>`;

  // The gem tabs remount their controls, so keep search and page state outside the DOM.
  function bindPicker(body, {
    items, row, empty, status, target, pick, compare, pageSize = Infinity,
    filters = {}, moreLabel = "显示更多",
  }) {
    const input = body.querySelector("[data-m-q]");
    const job = body.querySelector("[data-m-job]");
    const list = body.querySelector("[data-m-list]");
    const count = body.querySelector("[data-m-status]");
    const more = body.querySelector("[data-m-more]");
    filters.limit ??= pageSize;
    if (job) job.value = filters.job || "all";

    function draw() {
      const term = foldText((filters.query || "").trim(), meta.charMap);
      const profession = filters.job === "secret" ? "all" : filters.job;
      const matches = items.filter(item =>
        (!filters.job || filters.job === "all" || item.job === profession) &&
        (!term || item.hay.includes(term))
      );
      if (compare) matches.sort(compare);
      if (count) count.textContent = status(matches.length);
      list.innerHTML = matches.slice(0, filters.limit).map(row).join("") || `<div class="empty">${empty}</div>`;
      if (more) {
        more.innerHTML = matches.length > filters.limit
          ? `<button type="button" data-show-more>${moreLabel}（已展示 ${filters.limit} / ${matches.length}）</button>`
          : "";
      }
    }

    input.addEventListener("input", () => {
      filters.query = input.value;
      filters.limit = pageSize;
      draw();
    });
    job?.addEventListener("change", () => {
      filters.job = job.value;
      filters.limit = pageSize;
      draw();
    });
    more?.addEventListener("click", (ev) => {
      if (!ev.target.closest("[data-show-more]")) return;
      filters.limit += pageSize;
      draw();
    });
    list.addEventListener("click", (ev) => {
      const button = ev.target.closest(target);
      if (button) pick(button.dataset, draw);
    });
    draw();
    input.focus();
    return draw;
  }

  function openGearPicker(slotDef) {
    const pool = (equipBySlot.get(slotDef.slot) || []).filter((e) => e.item.jobs.includes(state.job));
    let sortKey = "ir";
    openModal(
      `选择${slotDef.label}（${jobLabels[state.job] || state.job} · 共 ${pool.length} 件可用）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜索装备名（支持简体 / 日文 / 英文 / ID）">
        <select data-m-sort>
          <option value="ir">按最高 IR</option>
          <option value="atk">按最高物攻</option>
          <option value="matk">按最高魔攻</option>
          <option value="def">按最高物防</option>
          <option value="mdef">按最高魔防</option>
        </select>
        <button type="button" class="primary" data-open-custom>✨ 自訂裝備</button>
      </div>
      ${pagedList}`,
      (body) => {
        const sortSel = body.querySelector("[data-m-sort]");
        const draw = bindPicker(body, {
          items: pool,
          pageSize: 80,
          empty: "没有找到匹配的装备",
          status: count => `匹配 ${count} / ${pool.length} 件（默认按最高星级装备，可在主界面随时切星级）`,
          compare(a, b) {
            const sa = tierStats(a.maxTier, a.item);
            const sb = tierStats(b.maxTier, b.item);
            return (Number(sb[sortKey] || 0) - Number(sa[sortKey] || 0)) || (sb.ir - sa.ir) || (Number(b.item.id) - Number(a.item.id));
          },
          row({ item, names, maxTier }) {
            const st = tierStats(maxTier, item);
            const statLine = st.missingStats ? `IR ${st.ir} · 基础攻防缺数据，未计入 · 重 ${st.w}` : item.kind === "weapon"
              ? `IR ${st.ir} · 物攻 ${st.atk} · 魔攻 ${st.matk} · 槽 ${maxTier.crest ?? 0}`
              : item.slot === "jewelry"
                ? `IR ${st.ir}${st.atk ? ` · 物攻 +${st.atk}` : ""}${st.matk ? ` · 魔攻 +${st.matk}` : ""} · 物防 ${st.def} · 魔防 ${st.mdef} · 重 ${st.w}`
                : `IR ${st.ir} · 物防 ${st.def} · 魔防 ${st.mdef} · 槽 ${maxTier.crest ?? 0} · 重 ${st.w}`;
            const curEq = state.gear[slotDef.key]?.id === item.id;
            return `
              <button type="button" class="builderPickItem${curEq ? " on" : ""}" data-pick-item="${esc(item.id)}" data-pick-tier="${esc(maxTier.id)}">
                ${equipIconHtml(item, 36)}
                <span class="builderPickMain">
                  <b>${esc(names.label)} <span class="tag accent">${esc(starLabel(st.q))}</span></b>
                  <span class="cardSub">${esc(statLine)}</span>
                </span>
              </button>`;
          },
          target: "[data-pick-item]",
          pick({ pickItem: id, pickTier: tierId }) {
            const prev = state.gear[slotDef.key];
            const sameItem = prev?.id === id;
            state.gear[slotDef.key] = {
              id,
              tierId,
              crests: sameItem ? (prev.crests || []) : [],
              rolls: sameItem ? (prev.rolls || []) : [],
              bonuses: sameItem ? (prev.bonuses || []) : [],
              plus: sameItem ? clampInt(prev.plus, 0, 3, 0) : 0,
            };
            selectedSlot = slotDef.key;
            closeModal();
            render();
          },
        });
        sortSel.addEventListener("change", () => { sortKey = sortSel.value; draw(); });
        body.querySelector("[data-open-custom]")?.addEventListener("click", () => {
          openCustomGearEditor(slotDef, null, body.querySelector("[data-m-q]").value.trim());
        });
      }
    );
  }

  function openCustomGearEditor(slotDef, existingGear = null, prefillName = "") {
    const isWeapon = slotDef.slot === "main" || slotDef.slot === "sub";
    const base = normalizeCustomGear(existingGear?.custom || { n: prefillName }, isWeapon);
    const numberField = (key, label, max, min = 0) => `
      <label class="customGearField">
        <span>${label}</span>
        <input type="number" name="${key}" min="${min}" max="${max}" value="${base[key]}">
      </label>`;
    const typeField = (key, label, choices) => `
      <label class="customGearField">
        <span>${label}</span>
        <select name="${key}">
          <option value="">無</option>
          ${Object.entries(choices).map(([k, v]) => `<option value="${k}" ${base[key] === k ? "selected" : ""}>${v}</option>`).join("")}
        </select>
      </label>`;
    const title = existingGear ? `編輯自訂${slotDef.label}` : `新增自訂${slotDef.label}（私服 / 改版裝備）`;

    openModal(
      title,
      `<form class="customGearForm" data-custom-form>
        <div class="customGearGrid">
          <label class="customGearField full">
            <span>裝備名稱（必填）</span>
            <input name="name" maxlength="40" required value="${esc(base.name === "自訂裝備" && !existingGear ? prefillName : base.name)}" placeholder="${isWeapon ? "如：虛空彎刀" : "如：自訂終局鎧甲"}">
          </label>
          <label class="customGearField">
            <span>星級</span>
            <select name="q">
              ${[
                [0, "0★"], [1, "★"], [2, "★★"], [3, "★★★"], [4, "★★★★"], [5, "★★★★+ (極限金星)"],
              ].map(([qv, ql]) => `<option value="${qv}" ${Number(base.q) === qv ? "selected" : ""}>${ql}</option>`).join("")}
            </select>
          </label>
          <label class="customGearField">
            <span>紋章槽數 (0~4)</span>
            <select name="crest">
              ${[4, 3, 2, 1, 0].map((n) => `<option value="${n}" ${Number(base.crest) === n ? "selected" : ""}>${n} 槽</option>`).join("")}
            </select>
          </label>
          ${numberField("ir", "IR (道具等級)", 999)}
          ${numberField("lv", "需求等級 LV", 999, 1)}
          ${numberField("w", "重量", 999)}
          ${isWeapon ? `
            ${numberField("atk", "物理攻擊力", 99999)}
            ${numberField("matk", "魔法攻擊力", 99999)}
            ${typeField("phys", "物理屬性", PHYS_LABELS)}
            ${typeField("ele", "附加元素屬性", ELEM_LABELS)}
          ` : `
            ${numberField("def", "物理防禦力", 99999)}
            ${numberField("mdef", "魔法防禦力", 99999)}
          `}
          ${numberField("blow", "擊飛強度", 9999)}
          ${numberField("ko", "眩暈攻擊力", 9999)}
          ${numberField("crit", "暴擊", 999)}
          ${numberField("end", "耐久力", 9999)}
          ${numberField("hp", "最大體力 (HP)", 99999)}
          ${numberField("st", "最大耐力 (ST)", 99999)}
        </div>
        <div class="cardSub" style="margin-top:8px">
          保存後可在右側詳情卡鑲嵌紋章，並自由添加特攻（如人類 / 龍族特攻）、異常積蓄（如聖吸）與附帶能力。
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px">
          <button type="button" data-close-modal>取消</button>
          <button type="submit" class="primary">${existingGear ? "保存修改" : "裝備到當前槽位"}</button>
        </div>
      </form>`,
      (body) => {
        const form = body.querySelector("[data-custom-form]");
        const nameInp = form.querySelector('input[name="name"]');
        form.addEventListener("submit", (ev) => {
          ev.preventDefault();
          const custom = normalizeCustomGear({
            ...Object.fromEntries(new FormData(form)),
            iconId: base.iconId || defaultIconForSlot(slotDef),
          }, isWeapon);
          const keep = existingGear || {};
          const prevCrests = Array.isArray(keep.crests) ? keep.crests.slice(0, custom.crest) : [];
          state.gear[slotDef.key] = {
            id: CUSTOM_GEAR_ID,
            tierId: CUSTOM_GEAR_ID,
            custom,
            crests: prevCrests,
            rolls: Array.isArray(keep.rolls) ? keep.rolls : [],
            bonuses: Array.isArray(keep.bonuses) ? keep.bonuses : [],
          };
          selectedSlot = slotDef.key;
          closeModal();
          toast(`${existingGear ? "已更新" : "已裝備"}自訂${slotDef.label}「${custom.name}」`);
          render();
        });
        nameInp?.focus();
      }
    );
  }

  function openCrestPicker(slotKey, crestIdx) {
    const eq = resolveSlot(slotKey);
    if (!eq) return;
    const wantSlot = eq.item.kind === "weapon" ? "weapon" : "armor";
    const slotCrests = crestIndex.filter((c) => (c.slot || "weapon") === wantSlot);
    const kindLabel = wantSlot === "weapon" ? "武器紋章" : "防具紋章";
    const placeholder = wantSlot === "weapon"
      ? "搜武器紋章名或效果（如：物理、魔法、吹飛、聖吸、龍族、減重）"
      : "搜防具紋章名或效果（如：物理防禦、魔法防禦、耐久、治癒、體力、火耐、石化、減重）";

    openModal(
      `選擇${kindLabel}（槽位 #${crestIdx + 1} · 共 ${slotCrests.length} 枚）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="${placeholder}">
      </div>
      ${pagedList}`,
      body => bindPicker(body, {
        items: slotCrests,
        pageSize: 80,
        empty: "没有匹配的紋章",
        status: count => `匹配 ${count} / ${slotCrests.length} 枚${kindLabel}`,
        row(c) {
          const dotColor = CREST_COLORS[c.color % CREST_COLORS.length] || "#7fb2ff";
          const active = eq.crests[crestIdx] === c.id;
          return `
            <button type="button" class="builderPickItem${active ? " on" : ""}" data-pick-crest="${esc(c.id)}">
              <span class="crestDot" style="background:${dotColor}"></span>
              <span class="builderPickMain">
                <b>${esc(c.label)} <span class="tag">R${c.rank}</span></b>
                <span class="cardSub">${esc(c.paramText || c.en || "")}</span>
              </span>
            </button>`;
        },
        target: "[data-pick-crest]",
        pick({ pickCrest }) {
          const g = state.gear[slotKey];
          if (!g) return;
          const next = Array.from({ length: eq.crestCount }, (_, i) => g.crests?.[i] || "");
          next[crestIdx] = pickCrest;
          g.crests = next;
          closeModal();
          render();
        },
      })
    );
  }

  const skillSlots = () => Array.from({ length: 8 }, (_, i) => state.skills[i] || "");

  function openSkillPicker(skillSlotIdx) {
    const isSub = skillSlotIdx >= 4;
    const panelStart = isSub ? 4 : 0;
    const panelLabel = isSub ? "次面板" : "主面板";
    const slotNum = (skillSlotIdx % 4) + 1;
    const list = builder.customSkills?.[state.job] || [];
    const mainSlice = state.skills.slice(0, 4);
    const subSlice = state.skills.slice(4, 8);
    openModal(
      `选择自定义技能 · ${panelLabel} 槽 ${slotNum}（${jobLabels[state.job] || state.job}）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜索技能名或中文说明">
      </div>
      ${pickerList}`,
      body => bindPicker(body, {
        items: list.map(sk => ({
          ...sk,
          hay: foldText(`${sk.zh} ${sk.ja} ${sk.en} ${sk.descZh}`, meta.charMap),
        })),
        empty: "没有匹配的技能",
        row(sk) {
          const inMain = mainSlice.includes(sk.id);
          const inSub = subSlice.includes(sk.id);
          const inCur = isSub ? inSub : inMain;
          return `
            <button type="button" class="builderPickItem${inCur ? " on" : ""}" data-pick-skill="${esc(sk.id)}">
              <span class="builderPickMain">
                <b>${esc(sk.zh)} ${inMain ? '<span class="tag ok">主面板</span>' : ""}${inSub ? '<span class="tag accent">次面板</span>' : ""}</b>
                <span class="cardSub">${esc(sk.ja || sk.en || "")}</span>
                ${sk.descZh ? `<span class="cardSub" style="color:var(--fg);white-space:pre-line">${esc(sk.descZh)}</span>` : ""}
              </span>
            </button>`;
        },
        target: "[data-pick-skill]",
        pick({ pickSkill: sid }) {
          const next = skillSlots();
          // Avoid duplicate skill within the same palette (allow sharing between main and sub palettes)
          for (let i = panelStart; i < panelStart + 4; i++) {
            if (i !== skillSlotIdx && next[i] === sid) next[i] = "";
          }
          next[skillSlotIdx] = sid;
          state.skills = next;
          closeModal();
          render();
        },
      })
    );
  }

  function openAbilityPicker() {
    openModal(
      `挑选能力（已选 ${state.abilities.length}/10 · 支持跨职业通用搭配）`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜能力名或效果（如：鬥勢、空擊、吹飛、魔攻、聖、耐力）">
        <select data-m-job>
          <option value="all">全部职业 + 通用秘傳</option>
          <option value="${esc(state.job)}">当前职业：${esc(jobLabels[state.job] || state.job)}</option>
          <option value="secret">仅通用秘傳</option>
          ${JOB_ORDER.map((jk) => `<option value="${esc(jk)}">${esc(jobLabels[jk] || jk)}</option>`).join("")}
        </select>
      </div>
      ${pagedList}`,
      body => bindPicker(body, {
        items: abilityIndex,
        pageSize: 100,
        empty: "没有匹配的能力",
        status(count) {
          const curCost = abilityCost();
          return `已选 ${state.abilities.length}/10 个能力 · Cost ${curCost}/${state.costCap} · 匹配 ${count} 条（点击即可装上或卸下）`;
        },
        row(a) {
          const active = state.abilities.includes(a.id);
          return `
            <button type="button" class="builderPickItem${active ? " on" : ""}" data-toggle-ab="${esc(a.id)}">
              <span class="builderPickMain">
                <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                  <b>${esc(a.label)}</b>
                  <span class="tag ok">Cost ${a.cost}</span>
                  <span class="tag">${esc(a.jobText)}</span>
                  ${active ? '<span class="tag accent">✓ 已选</span>' : ""}
                </span>
                ${a.descZh ? `<span class="cardSub" style="color:var(--fg);white-space:pre-line">${esc(a.descZh)}</span>` : ""}
              </span>
            </button>`;
        },
        target: "[data-toggle-ab]",
        pick({ toggleAb: id }, draw) {
          const idx = state.abilities.indexOf(id);
          if (idx >= 0) {
            state.abilities.splice(idx, 1);
          } else {
            if (state.abilities.length >= 10) {
              toast("最多可装备 10 个能力，请先卸下一个", true);
              return;
            }
            state.abilities.push(id);
          }
          draw();
          render();
        },
      })
    );
  }

  // Emblem gems and gear bonuses share an ability list, but only gems filter by job.
  function openBonusPicker(idx, slotKey) {
    const isGem = slotKey === undefined;
    const gear = state.gear[slotKey];
    if (!isGem && !gear) return;
    const cur = isGem ? state.emblem.gems[idx] : gear.bonuses?.[idx];
    const jobName = jobLabels[state.job] || state.job;
    const filters = {};
    let abLv = isGem && cur?.t !== "ab" ? 6 : Number(cur?.lv || 6);
    let mode = cur?.t === "red" || (!isGem && cur?.t === "pur") ? cur.t : "ab";
    const title = isGem
      ? `徽章石 · 鑲嵌寶石（槽 ${idx + 1} / 4）`
      : `${SLOT_BY_KEY.get(slotKey)?.label || slotKey} · 附帶能力 / 特殊詞條（龍戒・無上之戒・黑咒・快走）`;
    const tabs = isGem ? [
      ["ab", "🔵 能力寶石（如 魔充 LV.6）"],
      ["red", "🔴 特化 / 強化寶石（如 屬性傷害+%）"],
    ] : [
      ["ab", "🔵 能力（節魔 / 戰徒等）"],
      ["red", "🔴 黑咒 / 特化（雷之力・屬傷+%）"],
      ["pur", "🟣 特殊效果（極限衝刺ST減少等）"],
    ];
    const modeAttr = isGem ? "data-gem-mode" : "data-sb-mode";
    const tabMode = button => isGem ? button.dataset.gemMode : button.dataset.sbMode;

    function save(bonus) {
      if (isGem) state.emblem.gems[idx] = bonus;
      else {
        if (!Array.isArray(gear.bonuses)) gear.bonuses = [];
        gear.bonuses[idx] = bonus;
      }
      closeModal();
      render();
    }

    function drawText(panel) {
      const isPur = mode === "pur";
      const presets = isGem ? [
        `${jobName}的聖屬性傷害+20%`,
        `${jobName}的聖屬性傷害+17%`,
        `${jobName}的火屬性傷害+20%`,
        `${jobName}的冰屬性傷害+20%`,
        `${jobName}的雷屬性傷害+20%`,
        `${jobName}的暗屬性傷害+20%`,
        `${jobName}的物理傷害+15%`,
        `${jobName}的魔法傷害+15%`,
        `${jobName}的攻擊威力+15%`,
      ] : isPur ? [
        "極限衝刺ST減少消耗",
        "衝刺移動速度上升",
        "起跳高度上升",
        "受身耐力消耗減少",
        "復活救援速度上升",
        "爬怪耐力消耗減少",
      ] : [
        `${jobName}的聖屬性傷害+18%`,
        `${jobName}的聖屬性傷害+20%`,
        "雷之力85", "炎之力85", "冰之力85", "聖之力85", "暗之力85",
        `${jobName}的物理傷害+15%`,
        `${jobName}的魔法傷害+15%`,
      ];
      const intro = isGem
        ? `選擇常見強化寶石詞條，或直接輸入自訂數值（如「${jobName}的聖屬性傷害+20%」）：`
        : `點選常見${isPur ? "紫色特殊" : "紅色特化/黑咒"}詞條，或直接輸入自訂效果：`;
      const placeholder = isGem ? "輸入強化寶石效果…"
        : isPur ? "如：極限衝刺ST減少消耗" : `如：${jobName}的聖屬性傷害+18% / 雷之力85`;
      const attr = isGem ? "data-red" : "data-txt";
      panel.innerHTML = `
        <div class="cardSub" style="margin-bottom:6px">${esc(intro)}</div>
        <div class="searchRow" style="margin:0 0 10px">
          <input class="searchInput" ${attr}-input maxlength="60" value="${esc(cur?.t === mode ? cur.text || "" : "")}" placeholder="${esc(placeholder)}">
          <button type="button" class="primary" ${attr}-save>${isGem ? "確認鑲嵌" : "確認添加"}</button>
        </div>
        <div class="chipRow" ${attr}-presets>
          ${presets.map((t) => `<button type="button" class="chip" ${attr}-pick="${esc(t)}">${isPur ? "🟣" : "🔴"} ${esc(t)}</button>`).join("")}
        </div>`;
      const input = panel.querySelector(`[${attr}-input]`);
      panel.querySelector(`[${attr}-save]`).addEventListener("click", () => {
        const text = input.value.trim().slice(0, 60);
        if (text) save({ t: mode, text });
      });
      panel.querySelector(`[${attr}-presets]`).addEventListener("click", (ev) => {
        const button = ev.target.closest(`[${attr}-pick]`);
        if (button) save({ t: mode, text: isGem ? button.dataset.redPick : button.dataset.txtPick });
      });
      input.focus();
    }

    function drawAbilities(panel) {
      const placeholder = isGem
        ? "搜能力名或效果（如：魔充、攻聖、鬥勢、空擊、節魔）"
        : "搜能力名或效果（如：節魔、戰徒、魔充、攻聖、鬥勢）";
      const note = isGem ? "作為徽章石藍寶石鑲嵌，不佔 63 Cost" : "不佔 63 Cost，將自動匯入附帶能力列表";
      panel.innerHTML = `
        <div class="searchRow" style="margin:0 0 8px">
          <input class="searchInput" data-m-q placeholder="${placeholder}" value="${esc(filters.query || "")}">
          ${isGem ? `<select data-m-job style="min-width:120px">
            <option value="all">全部職業 + 秘傳</option>
            <option value="${esc(state.job)}">僅 ${esc(jobName)}</option>
            <option value="secret">僅通用秘傳</option>
          </select>` : ""}
          <select data-m-lv style="min-width:80px" aria-label="能力等級">
            ${[6, 5, 4, 3, 2, 1].map((lv) => `<option value="${lv}" ${lv === abLv ? "selected" : ""}>LV.${lv}</option>`).join("")}
          </select>
        </div>
        ${pagedList}`;
      const draw = bindPicker(panel, {
        items: abilityIndex,
        pageSize: 80,
        filters,
        empty: "沒有匹配的能力",
        moreLabel: "顯示更多",
        status: count => `匹配 ${count} / ${abilityIndex.length} 條能力（${note}）`,
        row(a) {
          const active = (!isGem || cur?.t === "ab") && cur?.id === a.id;
          return `
            <button type="button" class="builderPickItem${active ? " on" : ""}" data-pick-ab="${esc(a.id)}">
              <span class="gemIcon blue"></span>
              <span class="builderPickMain">
                <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                  <b>${esc(a.label)} LV.${abLv}</b>
                  <span class="tag">${esc(a.jobText)}</span>
                  ${isGem ? `<span class="cardSub">原 Cost ${a.cost}</span>` : ""}
                </span>
                ${a.descZh ? `<span class="cardSub" style="color:var(--fg);white-space:pre-line">${esc(a.descZh)}</span>` : ""}
              </span>
            </button>`;
        },
        target: "[data-pick-ab]",
        pick: ({ pickAb }) => save({ t: "ab", id: pickAb, lv: abLv }),
      });
      panel.querySelector("[data-m-lv]").addEventListener("change", (ev) => {
        abLv = Number(ev.target.value);
        draw();
      });
    }

    openModal(
      title,
      `<div class="pills" data-m-tabs style="margin:0 0 10px">
        ${tabs.map(([key, label]) => `<button type="button" class="pill ${mode === key ? "on" : ""}" ${modeAttr}="${key}">${label}</button>`).join("")}
      </div>
      <div data-m-panel></div>`,
      body => {
        const tabsEl = body.querySelector("[data-m-tabs]");
        const panel = body.querySelector("[data-m-panel]");
        const selector = `[${modeAttr}]`;
        function drawMode() {
          for (const button of tabsEl.querySelectorAll(selector)) {
            button.classList.toggle("on", tabMode(button) === mode);
          }
          if (mode === "ab") drawAbilities(panel);
          else drawText(panel);
        }
        tabsEl.addEventListener("click", ev => {
          const button = ev.target.closest(selector);
          if (!button) return;
          mode = tabMode(button);
          drawMode();
        });
        drawMode();
      }
    );
  }

  function openSlotRollPicker(slotKey, idx) {
    const g = state.gear[slotKey];
    if (!g) return;
    const def = SLOT_BY_KEY.get(slotKey);
    const cur = g.rolls?.[idx];
    const customVal = Number(cur?.[1] || 50);

    openModal(
      `${def?.label || slotKey} · 添加隨機鑑定屬性 / 異常積蓄詞條`,
      `<div class="searchRow" style="margin:0 0 8px">
        <input class="searchInput" data-m-q placeholder="搜詞條（如：技能封印、聖吸、聖防、物攻、龍族、火耐）">
        <label class="cardSub" style="display:inline-flex;align-items:center;gap:4px">
          數值
          <input type="number" data-m-val value="${customVal}" min="-500" max="500" style="width:70px;padding:4px 6px;font-size:12.5px">
        </label>
      </div>
      ${countedList}`,
      (body) => {
        const valInput = body.querySelector("[data-m-val]");
        const draw = bindPicker(body, {
          items: rollOptions,
          status: count => `共 ${count} 種詞條（黑碎之燈常用異常積蓄預設 50，可在右側上方調整數值）`,
          empty: "沒有匹配的詞條",
          row: o => `
            <button type="button" class="builderPickItem${cur?.[0] === o.key ? " on" : ""}" data-pick-roll="${esc(o.key)}" data-def-val="${o.defVal}">
              <span class="tag">${esc(o.group)}</span>
              <span class="builderPickMain"><b>${esc(o.label)}</b></span>
              <span class="tag accent">+${Number(valInput.value) || o.defVal}</span>
            </button>`,
          target: "[data-pick-roll]",
          pick({ pickRoll, defVal }) {
            const v = Number(valInput.value);
            const val = Number.isFinite(v) && v !== 0 ? Math.round(v) : Number(defVal || 50);
            if (!Array.isArray(g.rolls)) g.rolls = [];
            g.rolls[idx] = [pickRoll, val];
            closeModal();
            render();
          },
        });
        valInput.addEventListener("input", draw);
      }
    );
  }

  function updateEmblemStat(emStatInp) {
    const k = emStatInp.dataset.emStat;
    const val = Number(emStatInp.value);
    if (Number.isFinite(val) && val !== 0) {
      state.emblem.stats[k] = Math.max(-99, Math.min(999, Math.round(val)));
    } else {
      delete state.emblem.stats[k];
    }
  }

  function render() {
    if (!root.isConnected) return;
    const prevScrollY = window.scrollY;
    const prevEmGridScroll = root.querySelector(".emblemStatGrid")?.scrollTop || 0;
    const activeEmKey = document.activeElement?.matches?.("[data-em-stat]") ? document.activeElement.dataset.emStat : "";
    const totals = computeTotals();
    const hasSub = jobsWithSub.has(state.job);
    if (selectedSlot === "sub" && !hasSub) selectedSlot = "main";
    const jobStrip = jobs => JOB_ORDER.map(jk =>
      `<span class="inspectJobIcon${jobs.includes(jk) ? " on" : ""}" title="${esc(jobLabels[jk] || jk)}">${jobIconHtml(jk)}</span>`
    ).join("");

    function bonusRow(b, index, slotKey, innate) {
      if (!b) return "";
      const isGem = slotKey === undefined;
      const isAbility = isGem ? b.t === "ab" : b.t !== "red" && b.t !== "pur";
      const isPurple = !isGem && b.t === "pur";
      const icon = isAbility ? "blue" : isPurple ? "purple" : "red";
      const color = isAbility ? "#7cc4ff" : isPurple ? "#cfa3ff" : "#ff94a8";
      const ab = isAbility ? builder.abilityById.get(b.id) : null;
      const label = ab ? ab.zh || ab.ja || ab.en : `能力 #${b.id}`;
      const name = isAbility ? `${esc(label)} LV.${b.lv || 6}` : esc(b.text);
      const type = repeatsInnate(b, innate) ? "與固有效果重複，未計入"
        : isGem ? (isAbility ? "能力寶石" : "強化寶石")
        : isAbility ? "附帶能力" : isPurple ? "特殊效果" : "強化詞條";
      const change = isGem ? "點擊更換寶石" : isAbility ? "點擊更換附帶能力" : "點擊修改詞條";
      const remove = isGem ? "卸下寶石" : isAbility ? "移除附帶能力" : "移除詞條";
      const target = isGem ? `emgem="${index}"` : `slotab="${esc(slotKey)}" data-slotab-idx="${index}"`;
      return `
        <div class="inspectCrestRow filled">
          <button type="button" class="inspectCrestPick" data-open-${target} title="${change}">
            <span class="gemIcon ${icon}"></span>
            <span class="inspectCrestName">${name}</span>
            <span class="inspectCrestStat" style="color:${color}">${type}</span>
          </button>
          <button type="button" class="crestMiniBtn" data-del-${target} title="${remove}">×</button>
        </div>`;
    }

    const renderDollSlot = (slotKey) => {
      if (!slotKey) {
        return `<div class="dollSlot spacerSlot" aria-hidden="true"><span></span></div>`;
      }
      if (slotKey === "emblem") {
        const isSelected = selectedSlot === "emblem";
        const embItem = currentEmblemItem();
        const embName = embItem ? equipmentDisplay(meta, embItem, undefined, serverKey).label : `${jobLabels[state.job] || state.job} 徽章石`;
        const gemList = state.emblem?.gems || [];
        const hasAnyStat = Object.values(state.emblem?.stats || {}).some((v) => Number(v) !== 0);
        const gemCount = gemList.filter(Boolean).length;
        const gemDots = `<span class="dollCrestDots">${gemList.map((g) => {
          if (!g) return `<i></i>`;
          const col = g.t === "ab" ? "#56b2ff" : "#ee5d76";
          return `<i class="on" style="background:${col}"></i>`;
        }).join("")}</span>`;
        return `
          <button type="button" class="dollSlot filled emblemSlot${isSelected ? " active" : ""}${hasAnyStat || gemCount ? " hasNote" : ""}" data-doll-slot="emblem" title="珠寶:徽章石 · ${esc(embName)}（点击分配屬性與鑲嵌寶石）">
            ${embItem ? equipIconHtml(embItem, 48) : `<span class="emblemShield">${jobIconHtml(state.job)}</span>`}
            ${gemDots}
            <span class="dollStarBar emblemBar"><span>徽章</span>${gemCount ? `<small>+${gemCount}</small>` : ""}</span>
          </button>`;
      }
      const def = SLOT_BY_KEY.get(slotKey);
      const disabled = slotKey === "sub" && !hasSub;
      const isSelected = selectedSlot === slotKey;
      if (disabled) {
        return `
          <div class="dollSlot disabled" title="当前职业无副武器">
            <span class="dollSlotLabel">${esc(def.short)}</span>
            <span class="dollSlotSub">無</span>
          </div>`;
      }
      const eq = resolveSlot(slotKey);
      if (!eq) {
        return `
          <button type="button" class="dollSlot empty${isSelected ? " active" : ""}" data-doll-slot="${esc(slotKey)}" data-empty="1" title="点击选择${esc(def.label)}">
            <span class="dollSlotLabel">${esc(def.short)}</span>
            <span class="dollSlotPlus">+</span>
          </button>`;
      }
      if (eq.unavailable) {
        return `<button type="button" class="dollSlot filled${isSelected ? " active" : ""}" data-doll-slot="${esc(slotKey)}" title="仅有 Legacy 数据，未计入">
          <span class="dollSlotLabel">#${esc(eq.tier.id)}</span><span class="dollSlotSub">未计入</span>
        </button>`;
      }
      const { item, tier, crestCount, plus, crests, rolls, bonuses, innate, isCustom } = eq;
      const disp = slotItemDisplay(item, tier);
      const filledCrests = crests.filter(Boolean);
      const extras = bonuses.filter(b => b && !repeatsInnate(b, innate));
      const extraDotCount = (innate ? 1 : 0) + rolls.length + extras.length;
      const crestDots = crestCount > 0
        ? `<span class="dollCrestDots">${crests.map((cid) => {
            const c = cid ? builder.crestById.get(cid) : null;
            const col = c ? (CREST_COLORS[c.color % CREST_COLORS.length] || "#e07070") : "transparent";
            return `<i class="${c ? "on" : ""}" style="${c ? `background:${col}` : ""}"></i>`;
          }).join("")}</span>`
        : extraDotCount > 0
          ? `<span class="dollCrestDots">${[
              ...(innate ? [`<i class="on" style="background:${innate.t === "pur" ? "#b77dff" : "#56b2ff"}"></i>`] : []),
              ...extras.map(b => {
                const col = b?.t === "red" ? "#ee5d76" : b?.t === "pur" ? "#b77dff" : "#56b2ff";
                return `<i class="on" style="background:${col}"></i>`;
              }),
              ...rolls.map(() => `<i class="on" style="background:#e0b153"></i>`),
            ].join("")}</span>`
          : "";
      const rightTag = plus > 0
        ? `<small class="plusTag">+${plus}</small>`
        : filledCrests.length
          ? `<small>+${filledCrests.length}</small>`
          : extraDotCount
            ? `<small>+${extraDotCount}</small>`
            : "";
      return `
        <button type="button" class="dollSlot filled${isSelected ? " active" : ""}" data-doll-slot="${esc(slotKey)}" title="${esc(def.label)}：${esc(disp.label)}${plus > 0 ? `+${plus}` : ""}${isCustom ? "（自訂裝備）" : ""}（单击查看/編輯，双击更换）">
          ${equipIconHtml(item, 48)}
          ${crestDots}
          <span class="dollStarBar">${esc(starText(eq.stats.q))}${rightTag}</span>
        </button>`;
    };

    const renderInspectCard = () => {
      if (selectedSlot === "emblem") {
        const jobName = jobLabels[state.job] || state.job;
        const embItem = currentEmblemItem();
        const embDisp = embItem ? equipmentDisplay(meta, embItem, undefined, serverKey) : { label: `${jobName}紋章石` };
        const emStats = state.emblem?.stats || {};
        const emGems = state.emblem?.gems || [null, null, null, null];
        const gemCount = emGems.filter(Boolean).length;
        const statCount = Object.values(emStats).filter((v) => Number(v) !== 0).length;

        return `
          <div class="ddonInspect">
            <div class="inspectTop">
              ${embItem ? equipIconHtml(embItem, 48) : `<div class="inspectEmblemBadge">${jobIconHtml(state.job)}</div>`}
              <div style="flex:1;min-width:0">
                <div class="inspectTopMeta">
                  <span class="cardSub">珠寶：徽章石</span>
                  <span class="tag accent">EP 自選 + 4 寶石</span>
                </div>
                <div class="inspectTitle">
                  ${embItem ? `<a href="${esc(equipmentHash(serverKey, embItem, embItem.id))}">${esc(embDisp.label)}</a>` : esc(embDisp.label)}
                </div>
              </div>
              <div class="inspectTopBtns">
                ${statCount || emGems.some(Boolean) ? `<button type="button" data-clear-emblem title="重置徽章加點與寶石">重置</button>` : ""}
              </div>
            </div>

            <div class="inspectBigStats">
              <div class="inspectBigStat">
                <div class="cardSub">物理防禦力</div>
                <div class="inspectBigNum">${Number(emStats.def || 0)}</div>
              </div>
              <div class="inspectBigStat">
                <div class="cardSub">魔法防禦力</div>
                <div class="inspectBigNum">${Number(emStats.mdef || 0)}</div>
              </div>
            </div>

            <div class="inspectIrBar">
              <b>IR. ${embItem?.ir || 75}</b>
              <span>LV.1~</span>
              <span class="spacer"></span>
              <span style="font-size:11px;opacity:.9">已分配 ${statCount} 項屬性 · ${gemCount}/4 寶石</span>
            </div>

            <div class="inspectJobStrip">${jobStrip([state.job])}</div>

            <div class="inspectCrestSection">
              <div class="inspectSectionCap">徽章寶石槽（${gemCount} / 4 · 🔵 能力不佔 Cost / 🔴 特化傷害）</div>
              ${Array.from({ length: 4 }, (_, gi) => {
                const g = emGems[gi];
                if (!g) {
                  return `
                    <button type="button" class="inspectCrestRow empty" data-open-emgem="${gi}">
                      <span class="gemIcon empty"></span>
                      <span class="cardSub">寶石槽 ${gi + 1} · 點擊鑲嵌能力 / 強化寶石…</span>
                    </button>`;
                }
                return bonusRow(g, gi);
              }).join("")}
            </div>

            <div class="inspectEmblemStats">
              <div class="inspectSectionCap">自選屬性加成（對應遊戲內 EP 分配，即時匯入左欄總面板）</div>
              <div class="emblemStatGrid">
                ${EMBLEM_STAT_DEFS.map(([k, lbl]) => `
                  <label class="emblemStatItem">
                    <span>${esc(lbl)}</span>
                    <input type="number" data-em-stat="${esc(k)}" min="-99" max="999" value="${Number(emStats[k] || 0)}">
                  </label>`).join("")}
              </div>
            </div>

            <div class="inspectFoot">
              <span>集市 <b style="color:var(--err)">NG</b></span>
              <span>出售 <b>100 G</b></span>
              <span class="spacer"></span>
              <span class="cardSub">資料隨分享連結保存</span>
            </div>
          </div>`;
      }
      const def = SLOT_BY_KEY.get(selectedSlot) || SLOT_BY_KEY.get("main");
      const eq = resolveSlot(def.key);
      if (!eq) {
        const availCount = (equipBySlot.get(def.slot) || []).filter((e) => e.item.jobs.includes(state.job)).length;
        return `
          <div class="ddonInspect emptyInspect">
            <div class="inspectTop">
              <div class="inspectEmptyBadge">${esc(def.short)}</div>
              <div style="flex:1;min-width:0">
                <div class="cardSub">${esc(def.label)}</div>
                <div style="font-size:15px;font-weight:700;margin-top:2px">尚未装备</div>
              </div>
            </div>
            <div class="inspectIrBar">
              <span>${esc(jobLabels[state.job] || state.job)} 可选 ${availCount} 件</span>
            </div>
            <div class="inspectEmptyBody">
              <p class="cardSub" style="margin:0 0 12px">点击左侧纸娃娃中的任意装备格，或直接点击下方按钮为「${esc(def.label)}」挑选装备。</p>
              <button type="button" class="primary" data-open-gear="${esc(def.key)}" style="width:100%;padding:8px 12px">+ 选择 ${esc(def.label)}</button>
            </div>
          </div>`;
      }

      if (eq.unavailable) {
        const restore = buildHash("/s/legacy/builder", { b: encodeBuild(state) });
        return `<div class="ddonInspect emptyInspect">
          <div class="inspectEmptyBody">
            <b>${esc(def.label)} · #${esc(eq.tier.id)}</b>
            <p>此装备仅有 Legacy 数据。已保留原方案，装备和附加效果未计入本服数值。</p>
            <div class="chipRow">
              <a class="chip" href="${esc(restore)}">在 Legacy 恢复整套方案</a>
              <button type="button" data-open-gear="${esc(def.key)}">更换</button>
              <button type="button" data-clear-gear="${esc(def.key)}">卸下</button>
            </div>
          </div>
        </div>`;
      }
      const { item, tier, stats, crestCount, baseCrest, plus, maxPlus, crests, rolls, bonuses, innate, isCustom } = eq;
      const sell = serverKey === "legacy" ? tier.legacySell ?? item.legacySell ?? item.sell : tier.sell ?? item.sell;
      const disp = slotItemDisplay(item, tier);
      const isWeapon = item.kind === "weapon";

      // Per-item crest bonus preview
      let itemCrestAtk = 0, itemCrestMatk = 0, itemCrestDef = 0, itemCrestMdef = 0, itemWeightPct = 0;
      for (const cid of crests) {
        const c = cid ? builder.crestById.get(cid) : null;
        if (!c) continue;
        for (const [ck, cv] of c.params || []) {
          if (ck === "ATTACK_UP_ELEMENT") itemCrestAtk += Number(cv || 0);
          if (ck === "MAGICATTACK_UP_ELEMENT") itemCrestMatk += Number(cv || 0);
          if (ck === "DEFENCE_UP_ELEMENT") itemCrestDef += Number(cv || 0);
          if (ck === "MAGICDEFENSE_UP_ELEMENT") itemCrestMdef += Number(cv || 0);
          if (ck === "WEIGHT_DOWN_ELEMENT") itemWeightPct += Number(cv || 0);
        }
      }

      const tierControl = item.tiers.length > 1
        ? `<select class="inspectTierSel" data-change-tier="${esc(def.key)}" aria-label="星级">
            ${item.tiers.map((t) => {
              const effective = tierStats(t, item);
              return `<option value="${esc(t.id)}" ${t.id === tier.id ? "selected" : ""}>${esc(starLabel(effective.q))} (IR${effective.ir})</option>`;
            }).join("")}
          </select>`
        : `<span class="inspectStars">${esc(starText(stats.q))}</span>`;
      const plusControl = !isCustom && maxPlus > 0
        ? `<select class="inspectTierSel" data-change-plus="${esc(def.key)}" aria-label="品質強化擴槽" title="品質強化（擴充紋章槽上限至 4 槽）">
            ${Array.from({ length: maxPlus + 1 }, (_, p) => `<option value="${p}" ${p === plus ? "selected" : ""}>+${p} (${baseCrest + p}槽)</option>`).join("")}
          </select>`
        : "";

      const physTag = PHYS_LABELS[item.phys] ? `<span class="inspectMiniTag">${PHYS_LABELS[item.phys]}</span>` : "";
      const eleTag = ELEM_LABELS[item.ele] ? `<span class="inspectMiniTag ele">${ELEM_LABELS[item.ele]}</span>` : "";

      const primaryStat = (label, base, bonus) => `
        <div class="inspectBigStat">
          <div class="cardSub">${label}</div>
          <div class="inspectBigNum">${Number(base || 0) + bonus}</div>
          ${bonus ? `<div class="inspectBigSub">${esc(`基礎 ${base} + 紋章 ${bonus}`)}</div>` : ""}
        </div>`;

      const detailRows = [];
      if (!isWeapon) {
        if (Number(stats.atk || 0) > 0) detailRows.push(["物理攻擊力", `+${stats.atk}`]);
        if (Number(stats.matk || 0) > 0) detailRows.push(["魔法攻擊力", `+${stats.matk}`]);
      }
      const paramList = stats.params || [];
      let blowS = 0, blowB = 0;
      for (const [pk, pvRaw] of paramList) {
        const pv = Array.isArray(pvRaw) ? Number(pvRaw[0] || 0) : Number(pvRaw || 0);
        if (!Number.isFinite(pv)) continue;
        if (pk === "BLOW_POWER_SLASHING" || pk === "BLOW_POWER_S") blowS += pv;
        else if (pk === "BLOW_POWER_BBLUNT" || pk === "BLOW_POWER_B") blowB += pv;
      }
      if (blowS || blowB) {
        const blowVal = blowS && blowB && blowS !== blowB ? `${blowS} / ${blowB}` : String(Math.max(blowS, blowB));
        detailRows.push(["擊飛強度", blowVal]);
      }
      for (const [pk, pvRaw] of paramList) {
        if (pk === "BLOW_POWER_SLASHING" || pk === "BLOW_POWER_S" || pk === "BLOW_POWER_BBLUNT" || pk === "BLOW_POWER_B") continue;
        const pv = Array.isArray(pvRaw) ? Number(pvRaw[0] || 0) : Number(pvRaw || 0);
        if (!Number.isFinite(pv) || pv === 0) continue;
        detailRows.push([CUSTOM_PARAM_LABELS[pk] || paramLabels[pk] || pk, pv > 0 ? `+${pv}` : String(pv)]);
      }
      const rawItemW = Number(stats.w ?? 0);
      const clampedPct = Math.min(99, itemWeightPct);
      const itemNetW = itemWeightPct > 0 ? Math.max(0, Math.round(rawItemW * (100 - clampedPct) / 100)) : rawItemW;
      detailRows.push(["重量", itemWeightPct > 0 ? `${itemNetW}（原 ${rawItemW} · -${clampedPct}%）` : String(rawItemW)]);

      const crestRowsHtml = crestCount > 0
        ? `<div class="inspectCrestSection">
            <div class="inspectSectionCap">紋章槽（${crests.filter(Boolean).length} / ${crestCount}）</div>
            ${crests.map((cid, ci) => {
              const c = cid ? builder.crestById.get(cid) : null;
              if (!c) {
                return `
                  <button type="button" class="inspectCrestRow empty" data-open-crest="${esc(def.key)}" data-crest-idx="${ci}">
                    <span class="crestDot sm emptyDot"></span>
                    <span class="cardSub">紋章槽 ${ci + 1} · 点击镶嵌紋章…</span>
                  </button>`;
              }
              const dotColor = CREST_COLORS[c.color % CREST_COLORS.length] || "#e07070";
              const label = c.zh || c.ja || c.en || c.id;
              const pStr = (c.params || []).map(([k, v]) => `${crestParamLabels[k] || k}${v ? `+${v}${k === "WEIGHT_DOWN_ELEMENT" ? "%" : ""}` : ""}`).join(" ");
              const hasEmpty = crests.some((x) => !x);
              return `
                <div class="inspectCrestRow filled">
                  <button type="button" class="inspectCrestPick" data-open-crest="${esc(def.key)}" data-crest-idx="${ci}" title="点击更换紋章">
                    <span class="crestDot sm" style="background:${dotColor}"></span>
                    <span class="inspectCrestName">${esc(label)}</span>
                    ${pStr ? `<span class="inspectCrestStat">${esc(pStr)}</span>` : ""}
                  </button>
                  ${hasEmpty ? `<button type="button" class="crestMiniBtn" data-fill-crest="${esc(def.key)}" data-crest-id="${esc(cid)}" title="用此紋章填满其余空槽">⧉</button>` : ""}
                  <button type="button" class="crestMiniBtn" data-del-crest="${esc(def.key)}" data-crest-idx="${ci}" title="卸下紋章">×</button>
                </div>`;
            }).join("")}
          </div>`
        : "";

      const innateRowHtml = (() => {
        if (!innate) return "";
        const blue = innate.t === "ab";
        const icon = blue ? "blue" : "purple";
        const ab = blue ? builder.abilityById.get(innate.id) : null;
        const label = ab ? ab.zh || ab.ja || ab.en : `能力 #${innate.id}`;
        const name = blue ? `${esc(label)} LV.${innate.lv || 1}` : esc(innate.text);
        const desc = blue ? ab?.descZh : innate.desc;
        return `
          <div class="inspectCrestRow innate ${icon}">
            <div class="inspectCrestPick" style="cursor:default;flex-direction:column;align-items:stretch;gap:3px">
              <div style="display:flex;align-items:center;gap:7px">
                <span class="gemIcon ${icon}"></span>
                <span class="inspectCrestName" style="color:${blue ? "#b8deff" : "#e2c6ff"};font-weight:600">${name}</span>
                <span class="inspectCrestStat" style="color:${blue ? "#7cc4ff" : "#cfa3ff"}">首飾固有</span>
              </div>
              ${desc ? `<div class="cardSub" style="padding-left:18px;${blue ? "white-space:pre-line;" : ""}line-height:1.38">${esc(desc)}</div>` : ""}
            </div>
          </div>`;
      })();

      const maxRolls = isCustom ? 5 : 3;
      const rollSectionHtml = ROLLABLE_SLOTS.has(def.key) || isCustom
        ? `<div class="inspectCrestSection">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:2px">
              <span class="inspectSectionCap" style="margin:0">${
                isCustom
                  ? "自訂附加詞條與附帶能力（特攻 / 積蓄 / 屬性 / 能力）"
                  : innate
                    ? "自有固有能力 / 特效（自動生效 · 可額外補充隨機詞條）"
                    : "隨機鑑定詞條與附帶能力（黑燈 / 龍戒 / 黑咒）"
              }</span>
            </div>
            ${innateRowHtml}
            ${rolls.map(([pk, pv], ri) => {
              const opt = rollOptionByKey.get(pk);
              const lbl = opt ? opt.label : (CUSTOM_PARAM_LABELS[pk] || paramLabels[pk] || pk);
              return `
                <div class="inspectCrestRow filled">
                  <button type="button" class="inspectCrestPick" data-open-roll="${esc(def.key)}" data-roll-idx="${ri}" title="點擊修改詞條">
                    <span class="crestDot sm" style="background:#e0b153"></span>
                    <span class="inspectCrestName" style="color:#f5c27b">${esc(lbl)}</span>
                    <span class="inspectCrestStat">${Number(pv) >= 0 ? `+${pv}` : pv}</span>
                  </button>
                  <button type="button" class="crestMiniBtn" data-del-roll="${esc(def.key)}" data-roll-idx="${ri}" title="移除詞條">×</button>
                </div>`;
            }).join("")}
            ${bonuses.map((b, i) => bonusRow(b, i, def.key, innate)).join("")}
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px">
              ${rolls.length < maxRolls ? `<button type="button" class="inspectAddChip" data-open-roll="${esc(def.key)}" data-roll-idx="${rolls.length}">+ ${isCustom ? "特攻 / 積蓄 / 屬性" : "隨機屬性 / 積蓄"} (${rolls.length}/${maxRolls})</button>` : ""}
              ${bonuses.length < 2 ? `<button type="button" class="inspectAddChip blue" data-open-slotab="${esc(def.key)}" data-slotab-idx="${bonuses.length}">🔵 + 能力 / 特化 / 紫詞條 (${bonuses.length}/2)</button>` : ""}
            </div>
          </div>`
        : "";

      const srcTags = isCustom ? [] : itemSourcesSummary(tier.id);
      const baseSrcTags = isCustom ? ["自訂裝備"] : (srcTags.length ? srcTags : itemSourcesSummary(item.id));
      const matHref = isCustom ? "" : buildHash(`/s/${serverKey}/materials`, { q: disp.label, open: tier.id });
      const craftHref = isCustom ? "" : recipeHref(tier.id);

      return `
        <div class="ddonInspect">
          <div class="inspectTop">
            ${equipIconHtml(item, 48)}
            <div style="flex:1;min-width:0">
              <div class="inspectTopMeta">
                <span class="cardSub">${esc(def.label)}</span>
                ${tierControl}
                ${plusControl}
                ${isCustom ? `<span class="tag accent">自訂</span>` : ""}
              </div>
              <div class="inspectTitle">
                ${isCustom
                  ? `<span>${esc(disp.label)}</span>`
                  : `<a href="${esc(equipmentHash(serverKey, item, tier.id))}">${esc(disp.label)}${plus > 0 ? `<span class="plusBadge">+${plus}</span>` : ""}</a>`}
              </div>
            </div>
            <div class="inspectTopBtns">
              ${isCustom ? `<button type="button" data-edit-custom="${esc(def.key)}" title="編輯自訂裝備數值">✏️ 編輯</button>` : ""}
              <button type="button" data-open-gear="${esc(def.key)}">更換</button>
              <button type="button" data-clear-gear="${esc(def.key)}" title="卸下">×</button>
            </div>
          </div>

          <div class="inspectBigStats">
            ${stats.missingStats ? '<div class="cardSub">首饰基础攻防缺数据，未计入。已知附加属性照常计算。</div>' : isWeapon
              ? primaryStat(`物理攻擊力 ${physTag}`, stats.atk, itemCrestAtk)
              : primaryStat("物理防禦力", stats.def, itemCrestDef)}
            ${stats.missingStats ? "" : isWeapon
              ? primaryStat(`魔法攻擊力 ${eleTag}`, stats.matk, itemCrestMatk)
              : primaryStat("魔法防禦力", stats.mdef, itemCrestMdef)}
          </div>

          <div class="inspectIrBar">
            <b>IR. ${stats.ir || 0}</b>
            <span>LV.${stats.lv || item.lv || 1}~</span>
            <span class="spacer"></span>
            <span style="font-size:11px;opacity:.9">${baseSrcTags.length ? baseSrcTags.join(" / ") : "图鉴装备"}</span>
          </div>

          <div class="inspectJobStrip">${jobStrip(item.jobs)}</div>

          <div class="inspectDetails">
            ${detailRows.map(([k, v]) => `
              <div class="inspectDetailRow">
                <span>${esc(k)}</span>
                <b>${esc(v)}</b>
              </div>`).join("")}
          </div>

          ${crestRowsHtml}
          ${rollSectionHtml}

          <div class="inspectFoot">
            <span>集市 <b style="color:${item.bazaar ? "var(--ok)" : "var(--err)"}">${item.bazaar ? "OK" : "NG"}</b></span>
            ${!isCustom && sell != null ? `<span>出售 <b>${Number(sell).toLocaleString()} G</b></span>` : ""}
            <span class="spacer"></span>
            ${isCustom ? `<span class="cardSub">自訂裝備 · 隨分享連結保存</span>` : `${craftHref ? `<a class="chip" href="${esc(craftHref)}">⚒️ 配方</a>` : ""}<a class="chip" href="${esc(matHref)}">🧪 来源</a>`}
          </div>
        </div>`;
    };

    const renderEquipTab = () => {
      const totalCrestsEquipped = [...totals.usedCrestCounts.values()].reduce((a, b) => a + b, 0);
      const totalGearCount = totals.usedGearList.length;
      const totalGearSlots = hasSub ? 14 : 13;
      const statRow = (label, value, crest, equip) => {
        const title = equip === undefined ? "" : ` title="${crest ? `裝備 ${equip} + 紋章 ${crest}` : ""}"`;
        return `
          <div class="ddonStatRow">
            <span>${label}</span>
            <b${title}>${value}${crest ? `<small class="statCrestTag">+${crest}</small>` : ""}</b>
          </div>`;
      };
      // Bottom-left 6-cell quick summary (matches game's 6 orb slots)
      const quickHighlights = [];
      for (const [k, v] of [...totals.slayers.entries()].sort((a, b) => b[1] - a[1])) {
        quickHighlights.push({ dot: "#e0b153", label: paramLabels[k] || k, val: `+${v}` });
      }
      for (const [k, v] of [...totals.inflicts.entries()].sort((a, b) => b[1] - a[1])) {
        quickHighlights.push({ dot: "#c886ff", label: paramLabels[k] || k, val: `+${v}` });
      }
      for (const [k, lbl] of ELEMENT_RESISTS) {
        if (quickHighlights.length >= 6) break;
        const v = totals.elemResists[k] || 0;
        quickHighlights.push({ dot: "#57c08a", label: `${lbl}耐性`, val: v >= 0 ? `+${v}` : String(v) });
      }
      while (quickHighlights.length < 6) {
        quickHighlights.push({ dot: "#6f7785", label: "能力 Cost", val: `${totals.totalCost}/${state.costCap}` });
      }
      const sixGrid = quickHighlights.slice(0, 6);

      function bonusBar(kind, value, max) {
        const pct = Math.min(100, value > 0 ? Math.max(18, Math.round((value / max) * 100)) : 8);
        return `
          <div class="ddonBarItem">
            <div class="ddonBarHead">
              <span>${kind.toUpperCase()} 裝備加成</span>
              <b>+${value || 0}</b>
            </div>
            <div class="ddonBarTrack"><i class="${kind}" style="width:${pct}%"></i></div>
          </div>`;
      }

      const irTitle = totals.irCount
        ? `左側 8 格平均 IR：合計 ${totals.irSum} ÷ 8 向下取整（已裝 ${totals.irCount}/8 件，不含副武與首飾）`
        : "左側 8 格平均 IR（合計 ÷ 8 向下取整，不含副武與首飾）";

      return `
        <div class="ddonEquipLayout">
          <!-- Left: Status Panel (aligned with in-game left status table) -->
          <section class="ddonStatusPane">
            <div class="ddonCharHead">
              <div class="ddonCharName">
                <span class="ddonCrestMark">◆</span>
                <button type="button" class="ddonRenameBtn" data-rename-build title="点击修改当前方案名称">
                  <b>${esc(state.name || `${srvInfo.label}`)}</b>
                  <span class="ddonRenameIcon">✏️</span>
                </button>
              </div>
              <div class="ddonCharMeta">
                <span class="ddonJobBadge">${jobIconHtml(state.job)} ${esc(jobLabels[state.job] || state.job)}</span>
                <span class="ddonIrReadout" title="${esc(irTitle)}">IR. <b>${totals.avgIr || "—"}</b></span>
              </div>
            </div>

            <div class="ddonBarsRow">
              ${bonusBar("hp", totals.maxHp, 1000)}
              ${bonusBar("st", totals.maxSt, 600)}
            </div>

            <div class="ddonStatTable">
              ${statRow("物理攻擊力", totals.totalAtk, totals.crestAtk, totals.equipAtk)}
              ${statRow("魔法攻擊力", totals.totalMatk, totals.crestMatk, totals.equipMatk)}
              ${statRow("物理防禦力", totals.totalDef, totals.crestDef, totals.equipDef)}
              ${statRow("魔法防禦力", totals.totalMdef, totals.crestMdef, totals.equipMdef)}
              ${statRow("擊飛強度 (斬)", totals.blowSlash + totals.crestBlow, totals.crestBlow)}
              ${statRow("擊飛強度 (打)", totals.blowBlunt + totals.crestBlow)}
              ${statRow("暴擊", totals.crit)}
              ${statRow("耐久力", totals.endurance)}
              ${statRow("疲勞攻擊力", totals.fatigue)}
              ${statRow("生命治療力", totals.healing)}
              ${statRow("眩暈攻擊力", totals.knockout, totals.crestKo)}
              ${statRow("格擋力", totals.guard)}
            </div>

            <div class="ddonOrbGrid" data-goto-tab="resist" title="点击查看完整抗性与特性面板">
              ${sixGrid.map((g) => `
                <div class="ddonOrbRow">
                  <span class="ddonOrbDot" style="background:${g.dot}"></span>
                  <span class="ddonOrbLbl">${esc(g.label)}</span>
                  <b>${esc(g.val)}</b>
                </div>`).join("")}
            </div>
          </section>

          <!-- Center: Paper-Doll Equipment Slots (Top Lantern above Sub + Left 8 + Center + Right 8 ending in Emblem) -->
          <section class="ddonDollWrap">
            <div class="dollTopRow">
              <div class="dollTopHint">
                <span class="ddonJobBadge">${jobIconHtml(state.job)} ${esc(jobLabels[state.job] || state.job)}</span>
                <span class="ddonIrReadout" title="${esc(irTitle)}">IR. <b>${totals.avgIr || "—"}</b></span>
              </div>
              <div class="dollTopLantern">
                ${renderDollSlot("accessory")}
              </div>
            </div>
            <div class="ddonDollPane">
              <div class="dollCol leftCol">
                ${LEFT_SLOT_KEYS.map(renderDollSlot).join("")}
              </div>
              <div class="dollCenter">
                <div class="dollCanvas">
                  <div class="dollJobEmblem">${jobIconHtml(state.job)}</div>
                  <div class="dollJobName">${esc(jobLabels[state.job] || state.job)}</div>
                  <div class="dollSummaryPills">
                    <span>已裝備 <b>${totalGearCount} / ${totalGearSlots}</b></span>
                    <span>紋章 <b>${totalCrestsEquipped}</b> 枚</span>
                    <span style="${totals.totalCost > state.costCap ? "color:var(--err)" : ""}">Cost <b>${totals.totalCost} / ${state.costCap}</b></span>
                  </div>
                  <div class="dollQuickActions">
                    <button type="button" data-goto-tab="skills">⚡ 技能·能力</button>
                    <button type="button" data-goto-tab="sources">🧪 獲取與配方</button>
                  </div>
                  <div class="dollHint">单击空槽选装备 · 单击已装格在右侧改星/嵌紋章 · 双击更换</div>
                </div>
                <div class="dollWeightBar" title="${totals.crestWeightDown ? `原始重量 ${totals.weight} - 紋章減重 ${totals.crestWeightDown}` : "装备净重量"}">
                  <span class="dollWeightTier">⚖ ${weightTierLabel(totals.netWeight)}</span>
                  <b class="dollWeightNum">${totals.netWeight}</b>
                </div>
              </div>
              <div class="dollCol rightCol">
                ${RIGHT_SLOT_TRACK.map(renderDollSlot).join("")}
              </div>
            </div>
          </section>

          <!-- Right: In-game Dark Gold-Border Inspect & Crest Panel -->
          <section class="ddonInspectPane">
            ${renderInspectCard()}
          </section>
        </div>
      `;
    };

    const renderResistTab = () => {
      const elemHtml = ELEMENT_RESISTS.map(([k, lbl]) => {
        const val = totals.elemResists[k] || 0;
        const barW = Math.min(100, Math.abs(val));
        return `
          <div class="resistBox">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span>${lbl}屬性耐性</span>
              <b style="color:${val > 0 ? "var(--ok)" : val < 0 ? "var(--err)" : "var(--fg)"}">${val >= 0 ? `+${val}` : val}</b>
            </div>
            <div class="ddonBarTrack" style="margin-top:5px"><i class="${val < 0 ? "hp" : "st"}" style="width:${barW}%"></i></div>
          </div>`;
      }).join("");
      const ailmentHtml = [...totals.ailmentResists.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<span class="chip">${esc(paramLabels[k] || k)} <b>${v >= 0 ? `+${v}` : v}</b></span>`)
        .join("");
      const slayerHtml = [...totals.slayers.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<span class="chip hl">${esc(paramLabels[k] || k)} <b>+${v}</b></span>`)
        .join("");
      const inflictHtml = [...totals.inflicts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `<span class="chip">${esc(paramLabels[k] || k)} <b>+${v}</b></span>`)
        .join("");
      const extraHtml = [...totals.extraEffects.entries()]
        .map(([lbl, v]) => `<span class="chip">${esc(lbl)} <b>+${v}</b></span>`)
        .join("");

      return `
        <div class="ddonSubPane">
          <h3>屬性耐性</h3>
          <div class="resistGrid">${elemHtml}</div>

          <h3>對敵特攻（裝備 + 紋章合計）</h3>
          <div class="chipRow">${slayerHtml || `<span class="cardSub">尚未附加對敵特攻</span>`}</div>

          <h3>異常與弱化積蓄</h3>
          <div class="chipRow">${inflictHtml || `<span class="cardSub">尚未附加異常積蓄</span>`}</div>

          <h3>異常狀態耐性</h3>
          <div class="chipRow">${ailmentHtml || `<span class="cardSub">尚未附加異常耐性</span>`}</div>

          ${totals.emblemRedGems.length ? `<h3>徽章 / 首飾強化與特殊詞條</h3><div class="chipRow">${totals.emblemRedGems.map((g) => `<span class="chip hl" title="${esc(g.source)}">${g.t === "pur" ? "🟣" : "🔴"} ${esc(g.text)} <small class="cardSub">(${esc(g.source)})</small></span>`).join("")}</div>` : ""}

          ${extraHtml ? `<h3>其他特效與增益</h3><div class="chipRow">${extraHtml}</div>` : ""}
        </div>`;
    };

    const renderSkillsTab = () => {
      const jobSkills = builder.customSkills?.[state.job] || [];
      const jobSkillById = new Map(jobSkills.map((s) => [s.id, s]));
      const overCap = totals.totalCost > state.costCap;
      const pct = Math.min(100, Math.round((totals.totalCost / Math.max(1, state.costCap)) * 100));

      const renderSkillPanelSlots = (offset, isSub) => Array.from({ length: 4 }, (_, i) => {
        const idx = offset + i;
        const sid = state.skills[idx] || "";
        const sk = sid ? jobSkillById.get(sid) : null;
        const slotTag = `${isSub ? "次" : "主"} ${i + 1}`;
        if (!sk) {
          return `
            <div class="ddonSkillRow emptySlot" data-open-skill="${idx}">
              <span class="tag">${slotTag}</span>
              <span class="cardSub">点击选择${isSub ? "次面板" : "主面板"}技能…</span>
            </div>`;
        }
        return `
          <div class="ddonSkillRow filled">
            <div style="display:flex;align-items:center;gap:6px">
              <span class="tag ${isSub ? "" : "accent"}">${slotTag}</span>
              <b>${esc(sk.zh)}</b>
              <span class="cardSub">${esc(sk.ja || "")}</span>
              <span class="spacer"></span>
              <button type="button" data-open-skill="${idx}" style="padding:1px 7px;font-size:11px">更換</button>
              <button type="button" data-del-skill="${idx}" style="padding:1px 6px;font-size:11px">×</button>
            </div>
            ${sk.descZh ? `<div class="cardSub" style="white-space:pre-line;margin-top:4px">${esc(sk.descZh)}</div>` : ""}
          </div>`;
      }).join("");

      const mainCount = state.skills.slice(0, 4).filter(Boolean).length;
      const subCount = state.skills.slice(4, 8).filter(Boolean).length;

      const abilitySlotsHtml = Array.from({ length: 10 }, (_, idx) => {
        const id = state.abilities[idx];
        const a = id ? builder.abilityById.get(id) : null;
        if (!a) {
          return `
            <button type="button" class="ddonAbilityCell empty" data-add-ab>
              <span class="cardSub">+ 能力槽 ${idx + 1}</span>
            </button>`;
        }
        const jText = a.job === "all" ? "通用秘傳" : jobLabels[a.job] || a.job;
        return `
          <div class="ddonAbilityCell filled" title="${esc(a.descZh || "")}">
            <div class="ddonAbilityHead">
              <b>${esc(a.zh || a.ja || a.en)}</b>
              <span class="tag">${esc(jText)}</span>
              <span class="spacer"></span>
              <span class="ddonCostGem">${a.cost}</span>
              <button type="button" data-del-ab="${esc(id)}" style="padding:0 5px;font-size:11px;line-height:1.4" title="卸下">×</button>
            </div>
            ${a.descZh ? `<div class="cardSub ddonAbilityDesc">${esc(a.descZh)}</div>` : ""}
          </div>`;
      }).join("");

      return `
        <div class="ddonSkillsLayout">
          <div class="ddonSkillsLeft">
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px;flex-wrap:wrap">
              <div class="ddonPanelLabel">自定義技能 主面板 <small>${mainCount}/4</small></div>
              <span class="spacer"></span>
              <button type="button" data-swap-skill-panels title="互換主面板與次面板" style="padding:2px 8px;font-size:11.5px">⇅ 互換</button>
              <a class="chip" href="${esc(buildHash(`/s/${serverKey}/skills`, { job: state.job }))}">⚡ 技能倍率表 →</a>
            </div>
            <div class="ddonSkillStack">${renderSkillPanelSlots(0, false)}</div>

            <div style="display:flex;align-items:center;gap:6px;margin:12px 0 6px;flex-wrap:wrap">
              <div class="ddonPanelLabel sub">自定義技能 次面板 <small>${subCount}/4</small></div>
            </div>
            <div class="ddonSkillStack">${renderSkillPanelSlots(4, true)}</div>
          </div>

          <div class="ddonSkillsRight">
            <div class="ddonCostHeader">
              <div class="costBarWrap" style="flex:1">
                <div class="costBarFill${overCap ? " over" : ""}" style="width:${pct}%"></div>
                <span class="costBarText">${totals.totalCost} / ${state.costCap}${overCap ? "（超出上限）" : ""}</span>
              </div>
              <label class="cardSub" style="display:inline-flex;align-items:center;gap:4px">
                上限
                <input type="number" id="bCostCap" min="20" max="99" value="${state.costCap}" style="width:52px;padding:2px 6px;font-size:12px">
              </label>
              <button type="button" class="primary" id="bAddAbilityBtn" style="padding:4px 10px;font-size:12px">+ 挑選能力</button>
            </div>
            <div class="ddonAbilityMatrix">${abilitySlotsHtml}</div>
            ${totals.bonusAbilities.length ? `
              <div class="ddonBonusAbilityBox">
                <div class="inspectSectionCap" style="margin-bottom:6px">🔵 裝備 / 徽章石附帶能力（不計 Cost · 共 ${totals.bonusAbilities.length} 條）</div>
                <div class="ddonBonusAbilityGrid">
                  ${totals.bonusAbilities.map((b) => {
                    const ab = builder.abilityById.get(b.id);
                    const lbl = ab ? (ab.zh || ab.ja || ab.en) : `能力 #${b.id}`;
                    return `
                      <div class="ddonAbilityCell filled bonus" title="${esc(ab?.descZh || "")}">
                        <div class="ddonAbilityHead">
                          <span class="gemIcon blue"></span>
                          <b>${esc(lbl)} LV.${b.lv}</b>
                          <span class="spacer"></span>
                          <span class="cardSub">${esc(b.source)}</span>
                        </div>
                        ${ab?.descZh ? `<div class="cardSub ddonAbilityDesc">${esc(ab.descZh)}</div>` : ""}
                      </div>`;
                  }).join("")}
                </div>
              </div>` : ""}
          </div>
        </div>`;
    };

    const renderSourcesTab = () => {
      const sourceRows = [];
      for (const { slotLabel, item, tier, isCustom, plus } of totals.usedGearList) {
        const disp = slotItemDisplay(item, tier);
        if (isCustom) {
          sourceRows.push(`
            <div class="builderSourceRow">
              ${equipIconHtml(item, 24)}
              <span class="tag">${esc(slotLabel)}</span>
              <span class="tag accent">自訂</span>
              <b>${esc(disp.label)}</b>
              <span class="cardSub">自訂 / 私服裝備（手動錄入）</span>
            </div>`);
          continue;
        }
        const tags = itemSourcesSummary(tier.id);
        const baseTags = tags.length ? tags : itemSourcesSummary(item.id);
        const matHref = buildHash(`/s/${serverKey}/materials`, { q: disp.label, open: tier.id });
        const craftHref = recipeHref(tier.id);
        sourceRows.push(`
          <div class="builderSourceRow">
            ${equipIconHtml(item, 24)}
            <span class="tag">${esc(slotLabel)}</span>
            <a href="${esc(equipmentHash(serverKey, item, tier.id))}"><b>${esc(disp.label)}${plus > 0 ? `+${plus}` : ""}</b></a>
            <span class="cardSub">${baseTags.length ? baseTags.join(" / ") : "查看图鉴"}</span>
            <span class="spacer"></span>
            ${craftHref ? `<a class="chip" href="${esc(craftHref)}">⚒️ 配方</a>` : ""}
            <a class="chip" href="${esc(matHref)}">🧪 来源</a>
          </div>`);
      }
      for (const [cid, count] of totals.usedCrestCounts.entries()) {
        const c = builder.crestById.get(cid);
        const label = c ? (c.zh || c.ja || c.en || cid) : itemDisplay(meta, craft, cid).label;
        const tags = itemSourcesSummary(cid);
        const matHref = buildHash(`/s/${serverKey}/materials`, { q: label, open: cid });
        sourceRows.push(`
          <div class="builderSourceRow">
            <span class="crestDot sm" style="background:${c ? (CREST_COLORS[c.color % CREST_COLORS.length] || "#e07070") : "#7fb2ff"}"></span>
            <span class="tag accent">紋章 ×${count}</span>
            <a href="${esc(matHref)}"><b>${esc(label)}</b></a>
            <span class="cardSub">${tags.length ? tags.join(" / ") : "查看来源"}</span>
            <span class="spacer"></span>
            <a class="chip" href="${esc(matHref)}">🧪 来源</a>
          </div>`);
      }

      return `
        <div class="ddonSubPane">
          <h3>本套配裝 · ${esc(srvInfo.label)} 獲取與配方總覽（${sourceRows.length} 項）</h3>
          <div class="builderSourceList" style="max-height:none">
            ${sourceRows.length ? sourceRows.join("") : `<div class="empty">請先在「狀態·裝備」頁簽選擇裝備或紋章，這裡將自動匯總本服獲取途徑與製作配方</div>`}
          </div>
        </div>`;
    };

    const activePubToken = activePublished ? getPublishedToken(activePublished.server, activePublished.id) : "";
    const pubBannerHtml = activePublished
      ? activePubToken
        ? `<div class="ddonPubBanner mine">
            <span>✅ 你发布的线上方案「<b>${esc(activePublished.meta?.n || state.name || activePublished.id)}</b>」· 👁️ ${Number(activePublished.meta?.v || 0)} 次查看（仅你凭密钥可更新或下架）</span>
            <span class="spacer"></span>
            <button type="button" data-pub-update>☁️ 同步更新</button>
            <button type="button" data-pub-copy>🔗 复制链接</button>
            <button type="button" data-pub-key>🔑 查看密钥</button>
            <button type="button" data-pub-del style="color:var(--err)">🗑️ 下架</button>
          </div>`
        : `<div class="ddonPubBanner readonly">
            <span>🔒 线上只读方案「<b>${esc(activePublished.meta?.n || state.name || activePublished.id)}</b>」· 作者：<b>${esc(activePublished.meta?.a || "匿名")}</b> · 👁️ ${Number(activePublished.meta?.v || 0)} 次查看（可自由试改或另存为自己的新方案，无法修改原发布）</span>
            <span class="spacer"></span>
            <button type="button" data-pub-copy>🔗 复制链接</button>
            <button type="button" data-pub-claim>🔑 我是作者</button>
            <button type="button" data-pub-detach title="脱离线上引用并作为草稿编辑">× 脱离</button>
          </div>`
      : "";

    const equippedSkills = state.skills.slice(0, 8).filter(Boolean).length;
    const sourceItemCount = totals.usedGearList.length + totals.usedCrestCounts.size;
    const savedBuilds = loadSavedBuilds();

    root.innerHTML = `
      <div class="wrap">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <div style="font-size:17px;font-weight:700">${esc(srvInfo.label)} · 角色配装器</div>
          <span class="tag accent">遊戲介面佈局 · 14 槽紙娃娃 · 短鏈分享 · 線上廣場</span>
          <span class="spacer"></span>
          <button type="button" class="primary" id="bShareBtn">🔗 复制分享链接</button>
          <button type="button" id="bPublishBtn">☁️ 发布到广场</button>
          <button type="button" id="bSaveBtn">💾 保存方案</button>
          <select id="bLoadSel" style="padding:4px 8px;font-size:12px;max-width:210px">
            ${savedOptions(savedBuilds)}
          </select>
          <button type="button" id="bRenameBtn" style="padding:4px 8px;font-size:12px" title="修改当前方案名称">✏️ 改名</button>
          <button type="button" id="bDelSavedBtn" style="padding:4px 8px;font-size:12px" ${savedBuilds.length ? "" : "hidden"}>删方案</button>
          <button type="button" id="bResetBtn" style="padding:4px 9px;font-size:12px">清空</button>
        </div>

        <div class="pills" id="bJobs" style="margin-top:10px">
          ${JOB_ORDER.map((jk) => `
            <button type="button" class="pill iconLabel ${jk === state.job ? "on" : ""}" data-b-job="${esc(jk)}">
              ${jobIconHtml(jk)}${esc(jobLabels[jk] || jk)}
            </button>`).join("")}
        </div>

        ${pubBannerHtml}
        <div class="cardSub" style="margin-top:8px">
          装备以共享资料为基础${serverKey === "legacy" ? "，有 Legacy 记录时采用本服覆盖值" : ""}。纹章参考 Legacy，能力消耗参考 Arrowgene。自填数值仅用于模拟。
          ${totals.usedGearList.some(row => row.stats.missingStats) ? "<b>所选首饰基础攻防缺数据，未计入。</b>" : ""}
          ${totals.unavailableGear.length ? `<b>仅有 Legacy 数据，未计入本服数值：${totals.unavailableGear.map(row => esc(row.slotLabel + " #" + row.id)).join("、")}。点击装备格可恢复或卸下。</b>` : ""}
        </div>

        <div class="ddonSheet">
          <div class="ddonTabs" id="bMainTabs" role="tablist">
            <button type="button" class="ddonTab ${mainTab === "equip" ? "on" : ""}" data-mtab="equip">狀態·裝備</button>
            <button type="button" class="ddonTab ${mainTab === "resist" ? "on" : ""}" data-mtab="resist">抗性和特性</button>
            <button type="button" class="ddonTab ${mainTab === "skills" ? "on" : ""}" data-mtab="skills">技能·能力 <small>${equippedSkills}/8 技 · ${state.abilities.length}/10 · ${totals.totalCost}/${state.costCap}</small></button>
            <button type="button" class="ddonTab ${mainTab === "sources" ? "on" : ""}" data-mtab="sources">獲取與配方 <small>${sourceItemCount}</small></button>
            <button type="button" class="ddonTab ${mainTab === "gallery" ? "on" : ""}" data-mtab="gallery">🌐 配裝廣場 <small id="bGalTotal">${galleryItems?.length ?? ""}</small></button>
          </div>

          <div class="ddonSheetBody" id="bSheetBody">
            ${mainTab === "equip"
              ? renderEquipTab()
              : mainTab === "resist"
                ? renderResistTab()
                : mainTab === "skills"
                  ? renderSkillsTab()
                  : mainTab === "sources"
                    ? renderSourcesTab()
                    : gallery.html()}
          </div>
        </div>
      </div>
    `;

    updateGallery = mainTab === "gallery" ? gallery.bind(root) : null;
    updateGallery?.(galleryItems, galleryLoading, galleryError);

    // Bind top toolbar & tabs
    root.querySelector("#bJobs")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-b-job]");
      if (btn) switchJob(btn.dataset.bJob);
    });
    root.querySelector("#bMainTabs")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-mtab]");
      if (!btn) return;
      mainTab = btn.dataset.mtab;
      if (mainTab === "gallery" && galleryItems === null) {
        fetchGalleryList(false);
        return;
      }
      render();
    });
    root.querySelector("#bPublishBtn")?.addEventListener("click", () => openPublishModal(false));
    root.querySelector("[data-pub-update]")?.addEventListener("click", () => openPublishModal(true));
    root.querySelector("[data-pub-copy]")?.addEventListener("click", () => {
      if (activePublished) copyTextWithPrompt(buildPublicUrl(activePublished.id), "已复制线上广场链接", "复制以下广场分享链接：");
    });
    root.querySelector("[data-pub-key]")?.addEventListener("click", () => {
      if (!activePublished) return;
      const tok = getPublishedToken(activePublished.server, activePublished.id);
      if (tok) openTokenRevealModal("🔑 作者管理密钥", activePublished.id, tok, false);
    });
    root.querySelector("[data-pub-claim]")?.addEventListener("click", () => {
      if (activePublished) openClaimTokenModal(activePublished.id);
    });
    root.querySelector("[data-pub-del]")?.addEventListener("click", () => {
      if (activePublished) unpublishBuild(activePublished.id, activePublished.meta?.n || state.name || activePublished.id);
    });
    root.querySelector("[data-pub-detach]")?.addEventListener("click", () => {
      activePublished = null;
      history.replaceState(null, "", buildHash(`/s/${serverKey}/builder`));
      toast("已脱离线上方案引用，现在是本地草稿");
      render();
    });
    root.querySelector("#bShareBtn")?.addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const code = await encodeBuildCompressed(state);
        let shareHash = buildHash(`/s/${serverKey}/builder`, { b: code });
        let isShort = false;
        try {
          const res = await fetch("/api/build", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ code, server: serverKey }),
            signal: AbortSignal.timeout(4000),
          });
          if (res.ok) {
            const payload = await res.json();
            if (payload?.ok && typeof payload.id === "string" && payload.id) {
              shareHash = buildHash(`/s/${serverKey}/builder`, { id: payload.id });
              isShort = true;
            }
          }
        } catch {
          // Worker KV not bound or offline: seamlessly fall back to compact compressed URL
        }
        if (!root.isConnected) return;
        const url = `${location.origin}${location.pathname}${shareHash}`;
        const kind = isShort ? "配装短链接" : "压缩分享链接";
        await copyTextWithPrompt(url, `${kind}已复制到剪贴板（${url.length} 字符）`, `复制以下${kind}：`);
        if (root.isConnected) history.replaceState(null, "", shareHash);
      } finally {
        btn.disabled = false;
      }
    });
    async function renameCurrentBuild() {
      const prevName = state.name || "";
      const defName = prevName || `${jobLabels[state.job] || state.job} IR${totals.avgIr || 0}`;
      const raw = window.prompt("修改当前方案名称：", defName);
      if (raw === null) return;
      const nextName = raw.trim().slice(0, 40);
      if (!nextName || nextName === prevName) return;
      if (activeLocalBuild && activeLocalBuild.name === prevName) {
        const current = activeLocalBuild;
        const renamed = {
          ...current,
          name: nextName,
          updatedAt: Date.now(),
          data: { ...current.data, name: nextName },
        };
        if (!await persistSavedBuild("重命名", current, renamed) || !root.isConnected) return;
        activeLocalBuild = renamed;
        state.name = nextName;
        toast(`已重命名为「${nextName}」`);
      } else {
        activeLocalBuild = null;
        state.name = nextName;
        toast(`已设置方案名「${nextName}」（点击「保存方案」即可存至本地）`);
      }
      render();
    }

    root.querySelector("#bRenameBtn")?.addEventListener("click", renameCurrentBuild);
    root.querySelector("#bSaveBtn")?.addEventListener("click", async () => {
      const list = readForAction("保存");
      if (!list) return;
      const defName = state.name || `${jobLabels[state.job] || state.job} IR${totals.avgIr || 0}`;
      const name = window.prompt("给当前配装方案起个名字：", defName);
      if (!name || !name.trim()) return;
      const trimmed = name.trim().slice(0, 40);
      const current = activeLocalBuild?.name === trimmed ? activeLocalBuild : list.find((b) => b.name === trimmed);
      if (current && current !== activeLocalBuild && !window.confirm(`用当前配装覆盖「${trimmed}」？`)) return;
      const snap = decodeBuild(encodeBuild({ ...state, name: trimmed }));
      const entry = { name: trimmed, updatedAt: Date.now(), data: snap };
      if (!await persistSavedBuild("保存", current, entry) || !root.isConnected) return;
      activeLocalBuild = entry;
      state.name = trimmed;
      toast(`已保存方案「${trimmed}」`);
      render();
    });
    root.querySelector("#bLoadSel")?.addEventListener("change", (ev) => {
      const name = ev.target.value;
      if (!name) return;
      const list = readForAction("读取");
      if (!list) return;
      const entry = list.find(b => b.name === name);
      if (!entry) {
        toast(`方案「${name}」已不存在，请重新选择`, true);
        refreshSavedBuildControls();
        return;
      }
      const loaded = decodeBuild(encodeBuild(entry.data));
      if (!loaded) return;
      Object.assign(state, loaded);
      state.name = entry.name;
      activeLocalBuild = entry;
      activePublished = null;
      jobDrafts.clear();
      toast(`已读取方案「${entry.name}」`);
      render();
    });
    root.querySelector("#bDelSavedBtn")?.addEventListener("click", async () => {
      const list = readForAction("删除");
      if (!list) return;
      if (!list.length) {
        refreshSavedBuildControls();
        return;
      }
      const curIdx = activeLocalBuild ? list.findIndex((b) => b.name === activeLocalBuild.name) : -1;
      const names = list.map((b, i) => `${i + 1}. ${b.name}${i === curIdx ? "（当前）" : ""}`).join("\n");
      const raw = window.prompt(`输入要删除的方案编号（1~${list.length}）：\n${names}`, curIdx >= 0 ? String(curIdx + 1) : "");
      const idx = Number(raw) - 1;
      if (!Number.isInteger(idx) || !list[idx]) return;
      const removed = list[idx];
      if (!await persistSavedBuild("删除", removed, null) || !root.isConnected) return;
      if (activeLocalBuild?.name === removed.name) {
        activeLocalBuild = null;
        if (state.name === removed.name) state.name = "";
      }
      toast(`已删除方案「${removed.name}」`);
      render();
    });
    root.querySelector("#bResetBtn")?.addEventListener("click", () => {
      state.gear = {};
      state.skills = [];
      state.abilities = [];
      state.emblem = emptyEmblemState();
      state.name = "";
      activeLocalBuild = null;
      jobDrafts.delete(state.job);
      toast("已清空当前配装");
      render();
    });

    // Sheet body delegated events
    const bodyEl = root.querySelector("#bSheetBody");
    function chooseGear(key) {
      const def = SLOT_BY_KEY.get(key);
      if (def) openGearPicker(def);
    }

    const actions = Object.entries({
      "[data-goto-tab]": ({ gotoTab }) => {
        mainTab = gotoTab;
        render();
      },
      "[data-doll-slot]": ({ dollSlot, empty }) => {
        selectedSlot = dollSlot;
        if (empty === "1") chooseGear(dollSlot);
        else render();
      },
      "[data-clear-gear]": ({ clearGear }) => {
        delete state.gear[clearGear];
        render();
      },
      "[data-del-crest]": ({ delCrest, crestIdx }) => {
        const gear = state.gear[delCrest];
        if (gear?.crests) gear.crests[Number(crestIdx)] = "";
        render();
      },
      "[data-fill-crest]": ({ fillCrest, crestId }) => {
        const eq = resolveSlot(fillCrest);
        if (!eq || !state.gear[fillCrest]) return;
        state.gear[fillCrest].crests = eq.crests.map(x => x || crestId);
        render();
      },
      "[data-open-crest]": ({ openCrest, crestIdx }) => openCrestPicker(openCrest, Number(crestIdx)),
      "[data-open-emgem]": ({ openEmgem }) => openBonusPicker(Number(openEmgem)),
      "[data-del-emgem]": ({ delEmgem }) => {
        state.emblem.gems[Number(delEmgem)] = null;
        render();
      },
      "[data-clear-emblem]": () => {
        state.emblem = emptyEmblemState();
        render();
      },
      "[data-open-roll]": ({ openRoll, rollIdx }) => openSlotRollPicker(openRoll, Number(rollIdx)),
      "[data-del-roll]": ({ delRoll, rollIdx }) => {
        const gear = state.gear[delRoll];
        if (gear?.rolls) gear.rolls.splice(Number(rollIdx), 1);
        render();
      },
      "[data-open-slotab]": ({ openSlotab, slotabIdx }) => openBonusPicker(Number(slotabIdx), openSlotab),
      "[data-del-slotab]": ({ delSlotab, slotabIdx }) => {
        const gear = state.gear[delSlotab];
        if (gear?.bonuses) gear.bonuses.splice(Number(slotabIdx), 1);
        render();
      },
      "[data-rename-build]": renameCurrentBuild,
      "[data-edit-custom]": ({ editCustom }) => {
        const def = SLOT_BY_KEY.get(editCustom);
        const gear = state.gear[editCustom];
        if (def && gear?.id === CUSTOM_GEAR_ID) openCustomGearEditor(def, gear);
      },
      "[data-open-gear]": ({ openGear }) => chooseGear(openGear),
      "[data-swap-skill-panels]": () => {
        const padded = skillSlots();
        state.skills = [...padded.slice(4, 8), ...padded.slice(0, 4)];
        toast("已互換自定義技能主面板與次面板");
        render();
      },
      "[data-del-skill]": ({ delSkill }) => {
        const idx = Number(delSkill);
        const next = skillSlots();
        if (idx >= 0 && idx < 8) next[idx] = "";
        state.skills = next;
        render();
      },
      "[data-open-skill]": ({ openSkill }) => openSkillPicker(Number(openSkill)),
      "[data-del-ab]": ({ delAb }) => {
        state.abilities = state.abilities.filter(id => id !== delAb);
        render();
      },
      "#bGalRefresh": () => fetchGalleryList(true),
      "#bGalPublish": () => openPublishModal(false),
      "[data-gal-copy]": ({ galCopy }) => copyTextWithPrompt(buildPublicUrl(galCopy), "已复制广场分享链接", "复制以下广场分享链接："),
      "[data-gal-key]": ({ galKey }) => {
        const token = getPublishedToken(serverKey, galKey);
        if (token) openTokenRevealModal("🔑 作者管理密钥", galKey, token);
      },
      "[data-gal-del]": ({ galDel, galName }) => unpublishBuild(galDel, galName),
      "#bAddAbilityBtn, [data-add-ab]": openAbilityPicker,
    });
    bodyEl?.addEventListener("click", (ev) => {
      for (const [selector, action] of actions) {
        const button = ev.target.closest(selector);
        if (button) return action(button.dataset);
      }
    });

    bodyEl?.addEventListener("dblclick", (ev) => {
      const dollBtn = ev.target.closest("[data-doll-slot]");
      if (!dollBtn || dollBtn.dataset.empty === "1") return;
      chooseGear(dollBtn.dataset.dollSlot);
    });

    bodyEl?.addEventListener("change", (ev) => {
      const tierSel = ev.target.closest("[data-change-tier]");
      if (tierSel) {
        const g = state.gear[tierSel.dataset.changeTier];
        if (!g) return;
        g.tierId = tierSel.value;
        render();
        return;
      }
      const plusSel = ev.target.closest("[data-change-plus]");
      if (plusSel) {
        const key = plusSel.dataset.changePlus;
        const g = state.gear[key];
        if (!g) return;
        g.plus = clampInt(plusSel.value, 0, 3, 0);
        const eqAfter = resolveSlot(key);
        if (eqAfter && Array.isArray(g.crests) && g.crests.length > eqAfter.crestCount) {
          g.crests = g.crests.slice(0, eqAfter.crestCount);
        }
        render();
        return;
      }
      const emStatInp = ev.target.closest("[data-em-stat]");
      if (emStatInp) {
        updateEmblemStat(emStatInp);
        render();
        return;
      }
      if (ev.target.id === "bCostCap") {
        const val = Number(ev.target.value);
        if (Number.isFinite(val)) {
          state.costCap = Math.max(20, Math.min(99, Math.round(val)));
          render();
        }
      }
    });

    bodyEl?.addEventListener("input", (ev) => {
      const emStatInp = ev.target.closest("[data-em-stat]");
      if (emStatInp) {
        updateEmblemStat(emStatInp);
      }
    });

    const nextEmGrid = root.querySelector(".emblemStatGrid");
    if (nextEmGrid && prevEmGridScroll > 0) nextEmGrid.scrollTop = prevEmGridScroll;
    if (activeEmKey) {
      const targetInp = root.querySelector(`[data-em-stat="${activeEmKey}"]`);
      if (targetInp) targetInp.focus({ preventScroll: true });
    }
    if (prevScrollY > 0 || window.scrollY !== prevScrollY) {
      window.scrollTo({ top: prevScrollY, behavior: "instant" });
    }
  }

  render();

  const onStorage = (ev) => {
    if (ev.key === PUBLISHED_KEY || ev.key === null) {
      const stored = loadPublishedMap();
      for (const key of unsavedKeys) stored[key] = publishedMap[key];
      publishedMap = stored;
      render();
    } else if (ev.key === STORAGE_KEY) {
      refreshSavedBuildControls();
    }
  };
  window.addEventListener("storage", onStorage);
  const routeObserver = new MutationObserver(() => {
    if (root.isConnected) return;
    closeModal();
    window.removeEventListener("storage", onStorage);
    routeObserver.disconnect();
  });
  if (root.parentNode) routeObserver.observe(root.parentNode, { childList: true });
}
