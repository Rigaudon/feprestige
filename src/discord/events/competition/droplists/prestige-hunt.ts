// Drop list for the "Fe Prestige Hunt" competition, normalized from the
// organisers' spreadsheet (Fe_Prestige_Hunt.xlsx → POINTS & SETUP, rows 13–222).
// Points are the sheet's points ÷ 20, rounded half-up, for cleaner numbers
// (pets already include the sheet's 0.75 pet multiplier). Each line's comment
// keeps the sheet's original points, and its wording wherever the name here (the
// official OSRS name) differs. A "Vestige/gold ring" row became two items — the
// vestige and a literal Gold ring — worth the same.
//
// - kind "raid": raids, whose variants count as the raid — CoX CM, ToB Hard Mode
//   and ToA Expert drops are listed under (and their womKeys include) the base raid.
// - womKeys (Wise Old Man boss keys) drive the bounty: a drop gets the bonus when
//   one of its keys is in the active bounty. Dagannoth Kings is one entry for
//   three bosses, so each item names its own king. The wilderness trio include
//   their singles variants (Artio, Spindel, Calvar'ion), which share their drops.
//
// Keys are stored with submissions: don't rename them once the event starts.

import type { Boss } from "../types";

export const PRESTIGE_HUNT_BOSSES: Boss[] = [
  {
    key: "dks",
    name: "Dagannoth Kings",
    items: [
      { key: "berserker-ring", name: "Berserker ring", points: 3, womKeys: ["dagannoth_rex"] }, // sheet 60
      { key: "warrior-ring", name: "Warrior ring", points: 3, womKeys: ["dagannoth_rex"] }, // sheet 60
      { key: "seers-ring", name: "Seers ring", points: 3, womKeys: ["dagannoth_prime"] }, // sheet 60
      { key: "archers-ring", name: "Archers ring", points: 3, womKeys: ["dagannoth_supreme"] }, // sheet 60
      { key: "pet-dagannoth-rex", name: "Pet dagannoth rex", points: 81, icon: "Pet Dagannoth Rex.png", womKeys: ["dagannoth_rex"] }, // sheet 1620, "Rex pet"
      { key: "pet-dagannoth-prime", name: "Pet dagannoth prime", points: 81, icon: "Pet Dagannoth Prime.png", womKeys: ["dagannoth_prime"] }, // sheet 1620, "Prime pet"
      { key: "pet-dagannoth-supreme", name: "Pet dagannoth supreme", points: 81, icon: "Pet Dagannoth Supreme.png", womKeys: ["dagannoth_supreme"] }, // sheet 1620, "Supreme pet"
    ],
  },
  {
    key: "zulrah",
    name: "Zulrah",
    womKeys: ["zulrah"],
    items: [
      { key: "tanzanite-fang", name: "Tanzanite fang", points: 9 }, // sheet 170, "Tanz fang"
      { key: "magic-fang", name: "Magic fang", points: 9 }, // sheet 170
      { key: "serpentine-visage", name: "Serpentine visage", points: 9 }, // sheet 170, "Serp visage"
      { key: "tanzanite-mutagen", name: "Tanzanite mutagen", points: 112 }, // sheet 2230, "Tanz mutagen"
      { key: "magma-mutagen", name: "Magma mutagen", points: 112 }, // sheet 2230
      { key: "jar-of-swamp", name: "Jar of swamp", points: 51, icon: "Jar of Swamp.png" }, // sheet 1020
      { key: "pet-snakeling", name: "Pet snakeling", points: 51, icon: "Pet Snakeling.png" }, // sheet 1020, "Snakeling"
    ],
  },
  {
    key: "cerberus",
    name: "Cerberus",
    womKeys: ["cerberus"],
    items: [
      { key: "primordial-crystal", name: "Primordial crystal", points: 8 }, // sheet 160
      { key: "pegasian-crystal", name: "Pegasian crystal", points: 8 }, // sheet 160
      { key: "eternal-crystal", name: "Eternal crystal", points: 8 }, // sheet 160
      { key: "smouldering-stone", name: "Smouldering stone", points: 8 }, // sheet 160
      { key: "jar-of-souls", name: "Jar of souls", points: 31, icon: "Jar of Souls.png" }, // sheet 620
      { key: "hellpuppy", name: "Hellpuppy", points: 35 }, // sheet 700
    ],
  },
  {
    key: "kraken",
    name: "Kraken",
    womKeys: ["kraken"],
    items: [
      { key: "trident-of-the-seas", name: "Trident of the seas", points: 7, icon: "Trident of the Seas.png" }, // sheet 140, "Trident"
      { key: "kraken-tentacle", name: "Kraken tentacle", points: 6 }, // sheet 110, "Tentacle"
      { key: "jar-of-dirt", name: "Jar of dirt", points: 14, icon: "Jar of Dirt.png" }, // sheet 280
      { key: "pet-kraken", name: "Pet kraken", points: 31, icon: "Pet Kraken.png" }, // sheet 620
    ],
  },
  {
    key: "hydra",
    name: "Alchemical Hydra",
    womKeys: ["alchemical_hydra"],
    items: [
      { key: "hydras-claw", name: "Hydra's claw", points: 35 }, // sheet 690, "Hydra claw"
      { key: "hydra-leather", name: "Hydra leather", points: 18 }, // sheet 350
      { key: "hydra-tail", name: "Hydra tail", points: 18 }, // sheet 350
      { key: "jar-of-chemicals", name: "Jar of chemicals", points: 69, icon: "Jar of Chemicals.png" }, // sheet 1380
      { key: "ikkle-hydra", name: "Ikkle hydra", points: 78, icon: "Ikkle Hydra (serpentine).png" }, // sheet 1550
    ],
  },
  {
    key: "sire",
    name: "Abyssal Sire",
    womKeys: ["abyssal_sire"],
    items: [
      { key: "unsired", name: "Unsired", points: 4 }, // sheet 80
      { key: "jar-of-miasma", name: "Jar of miasma", points: 38, icon: "Jar of Miasma.png" }, // sheet 750
      { key: "abyssal-orphan", name: "Abyssal orphan", points: 73 }, // sheet 1460
    ],
  },
  {
    key: "maggot-king",
    name: "Maggot King",
    womKeys: ["maggot_king"],
    items: [
      { key: "crimson-kisten", name: "Crimson kisten", points: 29 }, // sheet 580
      { key: "elder-venator-fang", name: "Elder venator fang", points: 19 }, // sheet 380
      { key: "maggot-marquess", name: "Maggot marquess", points: 146 }, // sheet 2920
    ],
  },
  {
    key: "brutus",
    name: "Brutus",
    icon: "Brutus Boss icon.png",
    womKeys: ["brutus"],
    items: [
      { key: "beef", name: "Beef", points: 15 }, // sheet 300
    ],
  },
  {
    key: "mad-angel",
    name: "Mad Angel",
    womKeys: ["mad_angel"],
    items: [
      { key: "hallowfell", name: "Hallowfell", points: 4 }, // sheet 70
      { key: "jar-of-light", name: "Jar of light", points: 28, icon: "Jar of Light.png" }, // sheet 560
      { key: "aggy", name: "Aggy", points: 42 }, // sheet 830
    ],
  },
  {
    key: "shellbane",
    name: "Shellbane Gryphon",
    womKeys: ["shellbane_gryphon"],
    items: [
      { key: "jar-of-feathers", name: "Jar of feathers", points: 53, icon: "Jar of Feathers.png" }, // sheet 1050
      { key: "gull", name: "Gull", points: 59, icon: "Gull (pet).png" }, // sheet 1180
    ],
  },
  {
    key: "graardor",
    name: "General Graardor",
    womKeys: ["general_graardor"],
    items: [
      { key: "bandos-chestplate", name: "Bandos chestplate", points: 13 }, // sheet 250, "Bandos chest"
      { key: "bandos-tassets", name: "Bandos tassets", points: 13 }, // sheet 250
      { key: "bandos-boots", name: "Bandos boots", points: 13 }, // sheet 250
      { key: "bandos-hilt", name: "Bandos hilt", points: 17 }, // sheet 330
      { key: "pet-general-graardor", name: "Pet general graardor", points: 121, icon: "Pet General Graardor.png" }, // sheet 2420, "Pet graardor"
    ],
  },
  {
    key: "kreearra",
    name: "Kree'arra",
    womKeys: ["kreearra"],
    items: [
      { key: "armadyl-helmet", name: "Armadyl helmet", points: 13 }, // sheet 250, "Arma helm"
      { key: "armadyl-chestplate", name: "Armadyl chestplate", points: 13 }, // sheet 250, "Arma chest"
      { key: "armadyl-chainskirt", name: "Armadyl chainskirt", points: 13 }, // sheet 250, "Arma skirt"
      { key: "armadyl-hilt", name: "Armadyl hilt", points: 17 }, // sheet 340, "Arma hilt"
      { key: "pet-kreearra", name: "Pet kree'arra", points: 125, icon: "Pet Kree'arra.png" }, // sheet 2500, "Pet kree"
    ],
  },
  {
    key: "kril",
    name: "K'ril Tsutsaroth",
    womKeys: ["kril_tsutsaroth"],
    items: [
      { key: "steam-battlestaff", name: "Steam battlestaff", points: 4 }, // sheet 80, "Steam staff"
      { key: "zamorakian-spear", name: "Zamorakian spear", points: 4 }, // sheet 80, "Zammy spear"
      { key: "staff-of-the-dead", name: "Staff of the dead", points: 16, icon: "Staff of the Dead.png" }, // sheet 320, "Staff of dead"
      { key: "zamorak-hilt", name: "Zamorak hilt", points: 16 }, // sheet 320, "Zammy hilt"
      { key: "pet-kril-tsutsaroth", name: "Pet k'ril tsutsaroth", points: 118, icon: "Pet K'ril Tsutsaroth.png" }, // sheet 2350, "Pet kril"
    ],
  },
  {
    key: "zilyana",
    name: "Commander Zilyana",
    womKeys: ["commander_zilyana"],
    items: [
      { key: "saradomin-sword", name: "Saradomin sword", points: 4 }, // sheet 80, "Sara sword"
      { key: "saradomins-light", name: "Saradomin's light", points: 9 }, // sheet 170, "Sara light"
      { key: "armadyl-crossbow", name: "Armadyl crossbow", points: 17 }, // sheet 340, "ACB"
      { key: "saradomin-hilt", name: "Saradomin hilt", points: 17 }, // sheet 340, "Sara hilt"
      { key: "pet-zilyana", name: "Pet zilyana", points: 125, icon: "Pet Zilyana.png" }, // sheet 2500, "Pet zily"
    ],
  },
  {
    key: "callisto",
    name: "Callisto / Artio",
    icon: "Callisto icon.png",
    womKeys: ["callisto", "artio"],
    items: [
      { key: "voidwaker-hilt", name: "Voidwaker hilt", points: 4 }, // sheet 80, "Voidwaker piece"
      { key: "tyrannical-ring", name: "Tyrannical ring", points: 6 }, // sheet 120, "Ring"
      { key: "callisto-cub", name: "Callisto cub", points: 13 }, // sheet 260, "Pet callisto"
    ],
  },
  {
    key: "venenatis",
    name: "Venenatis / Spindel",
    icon: "Venenatis icon.png",
    womKeys: ["venenatis", "spindel"],
    items: [
      { key: "voidwaker-gem", name: "Voidwaker gem", points: 8 }, // sheet 150, "Voidwaker piece"
      { key: "treasonous-ring", name: "Treasonous ring", points: 11 }, // sheet 210, "Ring"
      { key: "venenatis-spiderling", name: "Venenatis spiderling", points: 24 }, // sheet 470, "Pet venenatis"
    ],
  },
  {
    key: "vetion",
    name: "Vet'ion / Calvar'ion",
    icon: "Vet'ion icon.png",
    womKeys: ["vetion", "calvarion"],
    items: [
      { key: "voidwaker-blade", name: "Voidwaker blade", points: 16 }, // sheet 310, "Voidwaker piece"
      { key: "ring-of-the-gods", name: "Ring of the gods", points: 22 }, // sheet 440, "Ring"
      { key: "vetion-jr", name: "Vet'ion jr.", points: 48, icon: "Vet'ion Jr..png" }, // sheet 960, "Pet Vetion"
    ],
  },
  {
    key: "vardorvis",
    name: "Vardorvis",
    womKeys: ["vardorvis"],
    items: [
      { key: "ultor-vestige", name: "Ultor vestige", points: 8 }, // sheet 160, "Vestige/gold ring - vard"
      { key: "gold-ring", name: "Gold ring", points: 8 }, // sheet 160, "Vestige/gold ring - vard", same as the vestige
      { key: "executioners-axe-head", name: "Executioner's axe head", points: 25 }, // sheet 490, "Executioners axe head"
      { key: "virtus-mask", name: "Virtus mask", points: 74 }, // sheet 1470, "Virtus mask - vard"
      { key: "virtus-robe-top", name: "Virtus robe top", points: 74 }, // sheet 1470, "Virtus top - vard"
      { key: "virtus-robe-bottom", name: "Virtus robe bottom", points: 74 }, // sheet 1470, "Virtus bottom - vard"
      { key: "butch", name: "Butch", points: 51 }, // sheet 1010, "Vardorvis Pet"
    ],
  },
  {
    key: "duke",
    name: "Duke Sucellus",
    womKeys: ["duke_sucellus"],
    items: [
      { key: "magus-vestige", name: "Magus vestige", points: 6 }, // sheet 110, "Vestige/gold ring - Duke"
      { key: "gold-ring", name: "Gold ring", points: 6 }, // sheet 110, "Vestige/gold ring - Duke", same as the vestige
      { key: "eye-of-the-duke", name: "Eye of the duke", points: 16, icon: "Eye of the Duke.png" }, // sheet 320, "Eye of duke"
      { key: "virtus-mask", name: "Virtus mask", points: 49 }, // sheet 970, "Virtus mask - Duke"
      { key: "virtus-robe-top", name: "Virtus robe top", points: 49 }, // sheet 970, "Virtus top - Duke"
      { key: "virtus-robe-bottom", name: "Virtus robe bottom", points: 49 }, // sheet 970, "Virtus bottom - Duke"
      { key: "baron", name: "Baron", points: 43 }, // sheet 850, "Duke Pet"
    ],
  },
  {
    key: "leviathan",
    name: "The Leviathan",
    womKeys: ["the_leviathan"],
    items: [
      { key: "venator-vestige", name: "Venator vestige", points: 8 }, // sheet 160, "Vestige/gold ring - Levi"
      { key: "gold-ring", name: "Gold ring", points: 8 }, // sheet 160, "Vestige/gold ring - Levi", same as the vestige
      { key: "leviathans-lure", name: "Leviathan's lure", points: 24 }, // sheet 470, "Leviathans Lure"
      { key: "virtus-mask", name: "Virtus mask", points: 71 }, // sheet 1420, "Virtus mask - Levi"
      { key: "virtus-robe-top", name: "Virtus robe top", points: 71 }, // sheet 1420, "Virtus top - Levi"
      { key: "virtus-robe-bottom", name: "Virtus robe bottom", points: 71 }, // sheet 1420, "Virtus bottom - Levi"
      { key: "lilviathan", name: "Lil'viathan", points: 58 }, // sheet 1160, "Leviathan Pet"
    ],
  },
  {
    key: "whisperer",
    name: "The Whisperer",
    womKeys: ["the_whisperer"],
    items: [
      { key: "bellator-vestige", name: "Bellator vestige", points: 7 }, // sheet 140, "Vestige/gold ring - Whisp"
      { key: "gold-ring", name: "Gold ring", points: 7 }, // sheet 140, "Vestige/gold ring - Whisp", same as the vestige
      { key: "sirens-staff", name: "Siren's staff", points: 21 }, // sheet 410, "Sirens Staff"
      { key: "virtus-mask", name: "Virtus mask", points: 61 }, // sheet 1220, "Virtus mask - Whisp"
      { key: "virtus-robe-top", name: "Virtus robe top", points: 61 }, // sheet 1220, "Virtus top - Whisp"
      { key: "virtus-robe-bottom", name: "Virtus robe bottom", points: 61 }, // sheet 1220, "Virtus bottom - Whisp"
      { key: "wisp", name: "Wisp", points: 60 }, // sheet 1190, "Whisperer Pet"
    ],
  },
  {
    key: "toa",
    name: "Tombs of Amascut",
    icon: "Tombs of Amascut - Normal Mode icon.png",
    kind: "raid",
    womKeys: ["tombs_of_amascut", "tombs_of_amascut_expert"],
    items: [
      { key: "osmumtens-fang", name: "Osmumten's fang", points: 11 }, // sheet 220, "Fang"
      { key: "lightbearer", name: "Lightbearer", points: 9 }, // sheet 180
      { key: "elidinis-ward", name: "Elidinis' ward", points: 15 }, // sheet 290, "Ward"
      { key: "masori-mask", name: "Masori mask", points: 22 }, // sheet 440
      { key: "masori-body", name: "Masori body", points: 22 }, // sheet 440
      { key: "masori-chaps", name: "Masori chaps", points: 22 }, // sheet 440
      { key: "tumekens-shadow", name: "Tumeken's shadow", points: 44 }, // sheet 880, "Shadow"
      { key: "tumekens-guardian", name: "Tumeken's guardian", points: 33 }, // sheet 660, "Tumeken guardian"
    ],
  },
  {
    key: "tob",
    name: "Theatre of Blood",
    icon: "Verzik Vitur icon.png",
    kind: "raid",
    womKeys: ["theatre_of_blood", "theatre_of_blood_hard_mode"],
    items: [
      { key: "avernic-defender-hilt", name: "Avernic defender hilt", points: 13 }, // sheet 250, "Avernic defender"
      { key: "ghrazi-rapier", name: "Ghrazi rapier", points: 51 }, // sheet 1010, "Rapier"
      { key: "sanguinesti-staff", name: "Sanguinesti staff", points: 51 }, // sheet 1010, "Sanguinesti"
      { key: "justiciar-faceguard", name: "Justiciar faceguard", points: 51 }, // sheet 1010, "Justiciar face"
      { key: "justiciar-chestguard", name: "Justiciar chestguard", points: 51 }, // sheet 1010, "Justiciar chest"
      { key: "justiciar-legguards", name: "Justiciar legguards", points: 51 }, // sheet 1010, "Justiciar legs"
      { key: "scythe-of-vitur", name: "Scythe of vitur", points: 102, icon: "Scythe of Vitur.png" }, // sheet 2030, "Scythe"
      { key: "lil-zik", name: "Lil' zik", points: 95, icon: "Lil' Zik.png" }, // sheet 1900, "Lil Zik"
      { key: "holy-ornament-kit", name: "Holy ornament kit", points: 84 }, // sheet 1670, ToB HMT
      { key: "sanguine-ornament-kit", name: "Sanguine ornament kit", points: 125 }, // sheet 2500, ToB HMT
      { key: "sanguine-dust", name: "Sanguine dust", points: 229 }, // sheet 4580, ToB HMT
    ],
  },
  {
    key: "cox",
    name: "Chambers of Xeric",
    icon: "Great Olm icon.png",
    kind: "raid",
    womKeys: ["chambers_of_xeric", "chambers_of_xeric_challenge_mode"],
    items: [
      { key: "arcane-prayer-scroll", name: "Arcane prayer scroll", points: 14 }, // sheet 270, "Arcane scroll"
      { key: "dexterous-prayer-scroll", name: "Dexterous prayer scroll", points: 14 }, // sheet 270, "Dex scroll"
      { key: "ancestral-hat", name: "Ancestral hat", points: 48 }, // sheet 950
      { key: "ancestral-robe-top", name: "Ancestral robe top", points: 48 }, // sheet 950, "Ancestral top"
      { key: "ancestral-robe-bottom", name: "Ancestral robe bottom", points: 48 }, // sheet 950, "Ancestral bottom"
      { key: "twisted-buckler", name: "Twisted buckler", points: 48 }, // sheet 950, "Buckler"
      { key: "dragon-hunter-crossbow", name: "Dragon hunter crossbow", points: 48 }, // sheet 950, "DHCB"
      { key: "dragon-claws", name: "Dragon claws", points: 64 }, // sheet 1270, "Claws"
      { key: "dinhs-bulwark", name: "Dinh's bulwark", points: 64 }, // sheet 1270, "Dinh bulwark"
      { key: "elder-maul", name: "Elder maul", points: 96 }, // sheet 1910
      { key: "kodai-insignia", name: "Kodai insignia", points: 96 }, // sheet 1910, "Kodai"
      { key: "twisted-bow", name: "Twisted bow", points: 96 }, // sheet 1910
      { key: "olmlet", name: "Olmlet", points: 127 }, // sheet 2530
      { key: "twisted-ancestral-colour", name: "Twisted ancestral colour kit", points: 10 }, // sheet 1250, "Twisted ancestral kit", CoX CM; set to 10 on 2026-12-19
      { key: "metamorphic-dust", name: "Metamorphic dust", points: 50 }, // sheet 6670, CoX CM; set to 50 on 2026-12-19
    ],
  },
  {
    key: "archive",
    name: "The Fractured Archive",
    kind: "raid",
    womKeys: ["the_fractured_archive"],
    items: [
      { key: "rondache", name: "Rondache", points: 34 }, // sheet 670
      { key: "zorya-tome", name: "Zorya tome", points: 42, icon: "Zorya's tome.png" }, // sheet 840
      { key: "horn-of-bran", name: "Horn of Bran", points: 56 }, // sheet 1120
      { key: "ascension-crossbows", name: "Ascension crossbows", points: 84 }, // sheet 1680
      { key: "obligator", name: "Obligator", points: 169 }, // sheet 3370
      { key: "orion", name: "Orion", points: 157 }, // sheet 3130
    ],
  },
  {
    key: "colosseum",
    name: "Fortis Colosseum",
    icon: "Sol Heredit icon.png",
    womKeys: ["sol_heredit"],
    items: [
      { key: "sunfire-fanatic-helm", name: "Sunfire fanatic helm", points: 9 }, // sheet 170, "Sunfire helm"
      { key: "sunfire-fanatic-cuirass", name: "Sunfire fanatic cuirass", points: 9 }, // sheet 170, "Sunfire body"
      { key: "sunfire-fanatic-chausses", name: "Sunfire fanatic chausses", points: 9 }, // sheet 170, "Sunfire legs"
      { key: "echo-crystal", name: "Echo crystal", points: 4 }, // sheet 70
      { key: "tonalztics-of-ralos", name: "Tonalztics of ralos", points: 28, icon: "Tonalztics of Ralos.png" }, // sheet 560, "Tonalztics"
      { key: "smol-heredit", name: "Smol heredit", points: 50, icon: "Smol Heredit.png" }, // sheet 1000
    ],
  },
  {
    key: "nex",
    name: "Nex",
    womKeys: ["nex"],
    items: [
      { key: "ancient-hilt", name: "Ancient hilt", points: 117 }, // sheet 2330
      { key: "nihil-horn", name: "Nihil horn", points: 58 }, // sheet 1160
      { key: "torva-full-helm", name: "Torva full helm", points: 58 }, // sheet 1160, "Torva helm"
      { key: "torva-platebody", name: "Torva platebody", points: 58 }, // sheet 1160, "Torva body"
      { key: "torva-platelegs", name: "Torva platelegs", points: 58 }, // sheet 1160, "Torva legs"
      { key: "zaryte-vambraces", name: "Zaryte vambraces", points: 39 }, // sheet 780, "Zaryte vamb"
      { key: "nexling", name: "Nexling", points: 28 }, // sheet 560
    ],
  },
  {
    key: "nightmare",
    name: "The Nightmare / Phosani's",
    icon: "The Nightmare icon.png",
    womKeys: ["nightmare", "phosanis_nightmare"],
    items: [
      { key: "nightmare-staff", name: "Nightmare staff", points: 28 }, // sheet 550
      { key: "inquisitors-great-helm", name: "Inquisitor's great helm", points: 38 }, // sheet 750, "Inq helm"
      { key: "inquisitors-hauberk", name: "Inquisitor's hauberk", points: 38 }, // sheet 750, "Inq body"
      { key: "inquisitors-plateskirt", name: "Inquisitor's plateskirt", points: 38 }, // sheet 750, "Inq legs"
      { key: "inquisitors-mace", name: "Inquisitor's mace", points: 61 }, // sheet 1210, "Inq mace"
      { key: "eldritch-orb", name: "Eldritch orb", points: 86 }, // sheet 1720
      { key: "harmonised-orb", name: "Harmonised orb", points: 86 }, // sheet 1720
      { key: "volatile-orb", name: "Volatile orb", points: 86 }, // sheet 1720
      { key: "little-nightmare", name: "Little Nightmare", points: 57 }, // sheet 1130
      { key: "jar-of-dreams", name: "Jar of dreams", points: 215, icon: "Jar of Dreams.png" }, // sheet 4300, "Jar dreams"
    ],
  },
  {
    key: "yama",
    name: "Yama",
    womKeys: ["yama"],
    items: [
      { key: "oathplate-helm", name: "Oathplate helm", points: 67 }, // sheet 1330
      { key: "oathplate-chest", name: "Oathplate chest", points: 67 }, // sheet 1330
      { key: "oathplate-legs", name: "Oathplate legs", points: 67 }, // sheet 1330
      { key: "soulflame-horn", name: "Soulflame horn", points: 34 }, // sheet 670
      { key: "yami", name: "Yami", points: 104 }, // sheet 2080
    ],
  },
  {
    key: "doom",
    name: "Doom of Mokhaiotl",
    womKeys: ["doom_of_mokhaiotl"],
    items: [
      { key: "mokhaiotl-cloth", name: "Mokhaiotl cloth", points: 70 }, // sheet 1390
      { key: "eye-of-ayak", name: "Eye of ayak", points: 73, icon: "Eye of Ayak.png" }, // sheet 1450
      { key: "avernic-treads", name: "Avernic treads", points: 77 }, // sheet 1540
      { key: "dom", name: "Dom", points: 56 }, // sheet 1120
    ],
  },
  {
    key: "vorkath",
    name: "Vorkath",
    womKeys: ["vorkath"],
    items: [
      { key: "dragonbone-necklace", name: "Dragonbone necklace", points: 30 }, // sheet 590
      { key: "jar-of-decay", name: "Jar of decay", points: 88, icon: "Jar of Decay.png" }, // sheet 1760, "Jar decay"
      { key: "vorki", name: "Vorki", points: 66 }, // sheet 1320
      { key: "draconic-visage", name: "Draconic visage", points: 147 }, // sheet 2940
      { key: "skeletal-visage", name: "Skeletal visage", points: 147 }, // sheet 2940
    ],
  },
  {
    key: "corp",
    name: "Corporeal Beast",
    womKeys: ["corporeal_beast"],
    items: [
      { key: "arcane-sigil", name: "Arcane sigil", points: 137 }, // sheet 2730
      { key: "spectral-sigil", name: "Spectral sigil", points: 137 }, // sheet 2730
      { key: "elysian-sigil", name: "Elysian sigil", points: 410 }, // sheet 8190
      { key: "jar-of-spirits", name: "Jar of spirits", points: 100, icon: "Jar of Spirits.png" }, // sheet 2000, "Jar spirits"
      { key: "pet-dark-core", name: "Pet dark core", points: 375 }, // sheet 7500
    ],
  },
  {
    key: "gg",
    name: "Grotesque Guardians",
    womKeys: ["grotesque_guardians"],
    items: [
      { key: "granite-maul", name: "Granite maul", points: 3 }, // added 2026-12-13 (not on sheet); set to 3 on 2026-12-19
      { key: "granite-ring", name: "Granite ring", points: 5 }, // added 2026-12-13 (not on sheet)
      { key: "granite-gloves", name: "Granite gloves", points: 5 }, // added 2026-12-19 (not on sheet)
      { key: "granite-hammer", name: "Granite hammer", points: 8 }, // sheet 210 (11 pts); set to 18 on 2026-12-13; set to 8 on 2026-12-19
      { key: "black-tourmaline-core", name: "Black tourmaline core", points: 11 }, // sheet 370; set to 11 on 2026-12-19
      { key: "jar-of-stone", name: "Jar of stone", points: 105, icon: "Jar of Stone.png" }, // sheet 3680, "Jar stone"; set to 105 on 2026-12-19
      { key: "noon", name: "Noon", points: 47 }, // sheet 1660; set to 47 on 2026-12-19
    ],
  },
  {
    key: "thermy",
    name: "Thermonuclear Smoke Devil",
    icon: "Thermonuclear smoke devil icon.png",
    womKeys: ["thermonuclear_smoke_devil"],
    items: [
      { key: "occult-necklace", name: "Occult necklace", points: 5 }, // sheet 90, "Occult"
      { key: "smoke-battlestaff", name: "Smoke battlestaff", points: 7 }, // sheet 130
      { key: "jar-of-smoke", name: "Jar of smoke", points: 25, icon: "Jar of Smoke.png" }, // sheet 500, "Jar smoke"
      { key: "pet-smoke-devil", name: "Pet smoke devil", points: 28, icon: "Pet Smoke Devil.png" }, // sheet 560
    ],
  },
  {
    key: "muspah",
    name: "Phantom Muspah",
    womKeys: ["phantom_muspah"],
    items: [
      { key: "venator-shard", name: "Venator shard", points: 10 }, // sheet 190
      { key: "muphin", name: "Muphin", points: 174, icon: "Muphin (ranged).png" }, // sheet 3470
    ],
  },
  {
    key: "cg",
    name: "Corrupted Gauntlet",
    icon: "Corrupted Hunllef icon.png",
    womKeys: ["the_corrupted_gauntlet"],
    items: [
      { key: "enhanced-crystal-weapon", name: "Enhanced crystal weapon seed", points: 139 }, // sheet 2780, "Enhanced seed"
      { key: "youngllef", name: "Youngllef", points: 209 }, // sheet 4170
    ],
  },
  {
    key: "hueycoatl",
    name: "The Hueycoatl",
    womKeys: ["the_hueycoatl"],
    items: [
      { key: "dragon-hunter-wand", name: "Dragon hunter wand", points: 20 }, // sheet 390
      { key: "tome-of-earth", name: "Tome of earth", points: 17, icon: "Tome of Earth.png" }, // sheet 340, "Tome earth"
      { key: "hueycoatl-hide", name: "Hueycoatl hide", points: 6 }, // sheet 110, "Huey hide"
      { key: "huberte", name: "Huberte", points: 56 }, // sheet 1120
    ],
  },
  {
    key: "araxxor",
    name: "Araxxor",
    womKeys: ["araxxor"],
    items: [
      { key: "noxious-pommel", name: "Noxious pommel", points: 13 }, // sheet 260
      { key: "noxious-point", name: "Noxious point", points: 13 }, // sheet 260
      { key: "noxious-blade", name: "Noxious blade", points: 13 }, // sheet 260
      { key: "araxyte-fang", name: "Araxyte fang", points: 13 }, // sheet 260
      { key: "nid", name: "Nid", points: 49 }, // sheet 990; set to 49 on 2026-12-19
      { key: "jar-of-venom", name: "Jar of venom", points: 33, icon: "Jar of Venom.png" }, // sheet 1320, "Jar venom"; set to 33 on 2026-12-19
    ],
  },
  {
    key: "mole",
    name: "Giant Mole",
    womKeys: ["giant_mole"],
    items: [
      { key: "baby-mole", name: "Baby mole", points: 116, icon: "Baby Mole.png" }, // sheet 2320
    ],
  },
  {
    key: "kbd",
    name: "King Black Dragon",
    womKeys: ["king_black_dragon"],
    items: [
      { key: "prince-black-dragon", name: "Prince black dragon", points: 150, icon: "Prince Black Dragon.png" }, // sheet 3000
    ],
  },
  {
    key: "sarachnis",
    name: "Sarachnis",
    womKeys: ["sarachnis"],
    items: [
      { key: "jar-of-eyes", name: "Jar of eyes", points: 75, icon: "Jar of Eyes.png" }, // sheet 1490, "Jar eyes"
      { key: "sraracha", name: "Sraracha", points: 84 }, // sheet 1680
    ],
  },
  {
    key: "kq",
    name: "Kalphite Queen",
    womKeys: ["kalphite_queen"],
    items: [
      { key: "dragon-chainbody", name: "Dragon chainbody", points: 3 }, // added 2026-12-13 (not on sheet); set to 3 on 2026-12-19
      { key: "dragon-pickaxe", name: "Dragon pickaxe", points: 9 }, // added 2026-12-13 (not on sheet); set to 9 on 2026-12-19
      { key: "kq-head", name: "Kq head", points: 3 }, // added 2026-12-19 (not on sheet)
      { key: "dragon-2h-sword", name: "Dragon 2h sword", points: 6 }, // added 2026-12-19 (not on sheet)
      { key: "jar-of-sand", name: "Jar of sand", points: 45, icon: "Jar of Sand.png" }, // sheet 2700, "Jar sand"; set to 45 on 2026-12-19
      { key: "kalphite-princess", name: "Kalphite princess", points: 51, icon: "Kalphite Princess.png" }, // sheet 3040; set to 51 on 2026-12-19
    ],
  },
  {
    key: "amoxliatl",
    name: "Amoxliatl",
    womKeys: ["amoxliatl"],
    items: [
      { key: "glacial-temotli", name: "Glacial temotli", points: 4 }, // sheet 70
      { key: "moxi", name: "Moxi", points: 79 }, // sheet 1580
    ],
  },
  {
    key: "scurrius",
    name: "Scurrius",
    womKeys: ["scurrius"],
    items: [
      { key: "scurry", name: "Scurry", points: 188 }, // sheet 3750
    ],
  },
  {
    key: "chaos-ele",
    name: "Chaos Elemental",
    womKeys: ["chaos_elemental"],
    items: [
      { key: "pet-chaos-elemental", name: "Pet chaos elemental", points: 24 }, // sheet 470
    ],
  },
  {
    key: "chaos-fanatic",
    name: "Chaos Fanatic",
    womKeys: ["chaos_fanatic"],
    items: [
      { key: "pet-chaos-elemental", name: "Pet chaos elemental", points: 47 }, // sheet 940
    ],
  },
  {
    key: "scorpia",
    name: "Scorpia",
    womKeys: ["scorpia"],
    items: [
      { key: "scorpias-offspring", name: "Scorpia's offspring", points: 95 }, // sheet 1890, "Scorpia offspring"
    ],
  },
];
