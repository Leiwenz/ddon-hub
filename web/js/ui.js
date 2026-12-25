export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function toast(msg, isError = false) {
  const host = document.getElementById("toast");
  if (!host) return;
  const el = document.createElement("div");
  if (isError) el.className = "err";
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}
