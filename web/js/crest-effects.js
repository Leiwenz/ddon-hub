// Only use an equipment key when its stacking relationship is known.
// Crest-only effects keep their source ID and never become random jewellery rolls.
export const SLAYER_CRESTS = {
  VsEm00_DEMIHUMAN_UP_ELEMENT: { label: "亞人特攻", stat: "DEMIHUMAN_SLAYER" },
  VsEm01_BEAST_UP_ELEMENT: { label: "獸類特攻", stat: "BEAST_SLAYER" },
  VsEm02_KIZIN_UP_ELEMENT: { label: "鬼人特攻", stat: "OGRE_SLAYER" },
  VsEm03_ZOMBIE_UP_ELEMENT: { label: "不死特攻", stat: "UNDEAD_SLAYER" },
  VsEm04_SKELETON_UP_ELEMENT: { label: "骸骨特攻", stat: "SKELETON_SLAYER" },
  VsEm05_WINGED_UP_ELEMENT: { label: "有翼特攻", stat: "WINGED_SLAYER" },
  VsEm06_GIANT_UP_ELEMENT: { label: "巨人特攻", stat: "GIANT_SLAYER" },
  VsEm07_SOFT_BODY_UP_ELEMENT: { label: "軟體特攻" },
  VsEm08_GHOST_UP_ELEMENT: { label: "靈體特攻", stat: "SPIRIT_SLAYER" },
  VsEm09_CURSE_UP_ELEMENT: { label: "魔族特攻", stat: "DEMON_SLAYER" },
  VsEm10_ART_EVIL_UP_ELEMENT: { label: "造魔特攻", stat: "GOLEM_SLAYER" },
  VsEm11_HUMAN_UP_ELEMENT: { label: "人類特攻", stat: "HUMAN_SLAYER" },
  VsEm12_ALCHEMY_UP_ELEMENT: { label: "煉金特攻", stat: "ALCHEMY_SLAYER" },
  VsEm13_DRAGON_UP_ELEMENT: { label: "龍族特攻", stat: "DRAGON_SLAYER" },
  VsEm14_EVIL_UP_ELEMENT: { label: "惡魔特攻" },
  VsEm15_EROSION_UP_ELEMENT: { label: "侵蝕特攻", stat: "CORRUPTED_SLAYER" },
  VsEm16_ARMORED_UP_ELEMENT: { label: "戰甲特攻", stat: "WARREADY_SLAYER" },
};

export const INFLICT_CRESTS = {
  PoisonSav_UP_ELEMENT: { label: "中毒積蓄值", stat: "INFLICT_POISON" },
  SlowSav_UP_ELEMENT: { label: "減速積蓄值", stat: "INFLICT_TORPOR" },
  SleepSav_UP_ELEMENT: { label: "睡眠積蓄值", stat: "INFLICT_SLEEP" },
  WaterSav_UP_ELEMENT: { label: "浸水積蓄值", stat: "INFLICT_DRENCHING" },
  OilSav_UP_ELEMENT: { label: "油污積蓄值", stat: "INFLICT_TARRING" },
  SealSav_UP_ELEMENT: { label: "技能封印積蓄值", stat: "INFLICT_SKILL_STIFLING" },
  SoftBodySav_UP_ELEMENT: { label: "軟體化積蓄值" },
  StoneSav_UP_ELEMENT: { label: "石化積蓄值", stat: "INFLICT_PETRIFICATION" },
  GoldSav_UP_ELEMENT: { label: "黃金化積蓄值", stat: "INFLICT_GOLDEN" },
  SpredSav_UP_ELEMENT: { label: "燃燒積蓄值", stat: "INFLICT_CATCHING_FIRE" },
  FreezeSav_UP_ELEMENT: { label: "凍結積蓄值", stat: "INFLICT_FROZEN_SOLID" },
  ShockSav_UP_ELEMENT: { label: "觸電積蓄值", stat: "INFLICT_SHOCK" },
  CrossSav_UP_ELEMENT: { label: "聖吸積蓄值", stat: "INFLICT_HOLY_DRAIN" },
  BlindSav_UP_ELEMENT: { label: "失明積蓄值", stat: "INFLICT_BLIND" },
  FallFireSav_UP_ELEMENT: { label: "火耐性降低積蓄值", stat: "INFLICT_FIRE_RES_DOWN" },
  FallIceSav_UP_ELEMENT: { label: "冰耐性降低積蓄值", stat: "INFLICT_ICE_RES_DOWN" },
  FallThunderSav_UP_ELEMENT: { label: "雷耐性降低積蓄值", stat: "INFLICT_THUNDER_RES_DOWN" },
  FallSaintSav_UP_ELEMENT: { label: "聖耐性降低積蓄值", stat: "INFLICT_HOLY_RES_DOWN" },
  FallBlindSav_UP_ELEMENT: { label: "闇耐性降低積蓄值", stat: "INFLICT_DARK_RES_DOWN" },
  FallAttackSav_UP_ELEMENT: { label: "物攻降低積蓄值", stat: "INFLICT_PHYS_ATK_DOWN" },
  FallDefSav_UP_ELEMENT: { label: "物防降低積蓄值", stat: "INFLICT_PHYS_DEF_DOWN" },
  FallMagicSav_UP_ELEMENT: { label: "魔攻降低積蓄值", stat: "INFLICT_MAG_ATK_DOWN" },
  FallMagicDefSav_UP_ELEMENT: { label: "魔防降低積蓄值", stat: "INFLICT_MAG_DEF_DOWN" },
};

export const CREST_EFFECT_LABELS = Object.fromEntries(
  Object.entries({ ...SLAYER_CRESTS, ...INFLICT_CRESTS }).map(([key, effect]) => [key, effect.label])
);
