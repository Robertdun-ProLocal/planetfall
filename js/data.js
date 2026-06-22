// ============================================================================
//  PLANETFALL — static game content: factions, tech tree, units, facilities.
//  All gameplay numbers live here so balance is one file.
// ============================================================================
(function (global) {

  // ---- FACTIONS -------------------------------------------------------------
  // mods: researchMod (mult), econMod (mult, energy/credits), growthMod (mult),
  //       mineralPerBase (flat +min at base tile), fungusNutrient (+1 nut in fungus),
  //       atkMod/defMod (combat mult), startCredits, startTechFree (tech id|null),
  //       police (free drone suppression placeholder), habBonus (+pop cap).
  const FACTIONS = [
    { id: 'gaia',  name: 'Gaian Union',        leader: 'Cdr. Deirdre Solenne', color: '#5dff9b',
      blurb: 'Stewards of Planet. Thrive amid the xenofungus where others choke.',
      mods: { fungusNutrient: 1, econMod: 1.0, researchMod: 1.0, growthMod: 1.0, ecoFriendly: true, startCredits: 30 } },
    { id: 'hive',  name: 'Human Hive',         leader: 'Chairman Sheng-ji Yang', color: '#ff7a59',
      blurb: 'Order through unity. Vast disciplined populations, deep industry.',
      mods: { mineralPerBase: 1, growthMod: 1.15, researchMod: 0.9, habBonus: 2, startCredits: 0 } },
    { id: 'uni',   name: 'University of Planet', leader: 'Prov. Prokhor Zakharov', color: '#6fb3ff',
      blurb: 'Knowledge above all. Research outpaces every rival.',
      mods: { researchMod: 1.3, growthMod: 1.0, econMod: 1.0, startTechFree: 'infonet', startCredits: 50 } },
    { id: 'morgan',name: 'Morgan Industries',  leader: 'CEO Nwabudike Morgan',  color: '#e9c46a',
      blurb: 'Profit is the engine. Energy credits flow like water.',
      mods: { econMod: 1.4, researchMod: 1.0, growthMod: 0.95, startCredits: 130 } },
    { id: 'spartan', name: 'Spartan Federation', leader: 'Col. Corazon Santiago', color: '#c7d0d6',
      blurb: 'Survival is earned. Hardened soldiers, superior morale.',
      mods: { atkMod: 1.25, defMod: 1.15, researchMod: 0.95, freeProto: true, startCredits: 20 } },
    { id: 'believe', name: 'Lord’s Believers', leader: 'Sister Miriam Godwinson', color: '#ffd1dc',
      blurb: 'Faith made manifest. Zealots strike with terrible conviction.',
      mods: { atkMod: 1.3, researchMod: 0.75, growthMod: 1.1, startCredits: 0 } },
    { id: 'peace', name: 'Peacekeeping Forces', leader: 'Cdr. Pravin Lal',       color: '#86e3ff',
      blurb: 'The charter endures. Larger cities, steady hands.',
      mods: { habBonus: 4, growthMod: 1.0, researchMod: 1.05, startCredits: 40 } },
  ];

  // ---- TECH TREE ------------------------------------------------------------
  // tier drives column layout. prereqs = tech ids. unlocks = human-readable.
  // cost = base research points (scaled by game later).
  const TECHS = [
    // Tier 1
    { id: 'biogen',  name: 'Biogenetics',        tier: 1, cost: 30, prereqs: [], unlocks: ['Recycling Tanks'] },
    { id: 'infonet', name: 'Information Networks',tier: 1, cost: 30, prereqs: [], unlocks: ['Network Node'] },
    { id: 'physics', name: 'Applied Physics',    tier: 1, cost: 36, prereqs: [], unlocks: ['Laser Infantry'] },
    { id: 'psych',   name: 'Social Psych',       tier: 1, cost: 36, prereqs: [], unlocks: ['Recreation Commons'] },
    // Tier 2
    { id: 'mobility',name: 'Doctrine: Mobility', tier: 2, cost: 56, prereqs: ['physics'], unlocks: ['Impact Rover'] },
    { id: 'indecon', name: 'Industrial Economics',tier: 2, cost: 56, prereqs: ['infonet'], unlocks: ['Energy Bank'] },
    { id: 'ecology', name: 'Centauri Ecology',   tier: 2, cost: 50, prereqs: ['biogen'], unlocks: ['Boreholes', 'Condensers'] },
    { id: 'ethics',  name: 'Ethical Calculus',   tier: 2, cost: 50, prereqs: ['psych'], unlocks: ['Children’s Creche'] },
    { id: 'flex',    name: 'Doctrine: Flexibility',tier: 2, cost: 56, prereqs: ['physics'], unlocks: ['Transport Foil', 'Gun Foil'] },
    // Tier 3
    { id: 'indauto', name: 'Industrial Automation',tier: 3, cost: 90, prereqs: ['indecon'], unlocks: ['Hab Complex'] },
    { id: 'supercon',name: 'Superconductor',     tier: 3, cost: 96, prereqs: ['physics', 'indecon'], unlocks: ['Plasma Sentinel'] },
    { id: 'genejack',name: 'Gene Splicing',      tier: 3, cost: 84, prereqs: ['ecology'], unlocks: ['+1 nutrient farms'] },
    { id: 'envecon', name: 'Environmental Econ',  tier: 3, cost: 90, prereqs: ['ethics', 'ecology'], unlocks: ['Tree Farm'] },
    // Tier 4
    { id: 'fusion',  name: 'Fusion Power',       tier: 4, cost: 150, prereqs: ['supercon'], unlocks: ['Fusion Lab', 'Chaos Trooper'] },
    { id: 'neural',  name: 'Neural Grafting',    tier: 4, cost: 140, prereqs: ['genejack', 'ethics'], unlocks: ['Bioenhancement'] },
    { id: 'doctrine',name: 'Doctrine: Air Power', tier: 4, cost: 150, prereqs: ['mobility', 'supercon'], unlocks: ['Needlejet'] },
    // Tier 5
    { id: 'orbital', name: 'Orbital Spaceflight', tier: 5, cost: 230, prereqs: ['fusion'], unlocks: ['Sky Hydroponics'] },
    { id: 'singular',name: 'Singularity Mechanics',tier: 5, cost: 260, prereqs: ['fusion', 'doctrine'], unlocks: ['Singularity Engine'] },
  ];

  // ---- UNITS ----------------------------------------------------------------
  // role: colony|former|combat|recon|sea|air ; cost in minerals.
  // atk/def base power; moves; hp baseline 10 (* size). tech null = available at start.
  const UNITS = [
    { id: 'colony',   name: 'Colony Pod',     glyph: '⌂', role: 'colony', cost: 30, moves: 1, atk: 0, def: 1, tech: null,
      desc: 'Founds a new base. The seed of empire.' },
    { id: 'former',   name: 'Terraformer',    glyph: '⚒', role: 'former', cost: 30, moves: 1, atk: 0, def: 1, tech: null,
      desc: 'Reshapes the land: farms, mines, solar, roads, forest, fungus removal.' },
    { id: 'scout',    name: 'Scout Patrol',   glyph: '⚲', role: 'recon',  cost: 10, moves: 1, atk: 1, def: 1, tech: null,
      desc: 'Cheap recon and early garrison.' },
    { id: 'laser',    name: 'Laser Infantry', glyph: '⚔', role: 'combat', cost: 20, moves: 1, atk: 4, def: 2, tech: 'physics',
      desc: 'Reliable line attacker.' },
    { id: 'guardian', name: 'Synth Guardian', glyph: '⛨', role: 'combat', cost: 20, moves: 1, atk: 1, def: 4, tech: 'physics',
      desc: 'Dedicated base defender.' },
    { id: 'rover',    name: 'Impact Rover',   glyph: '⚙', role: 'combat', cost: 24, moves: 2, atk: 5, def: 2, tech: 'mobility',
      desc: 'Fast hard-hitting raider.' },
    { id: 'plasma',   name: 'Plasma Sentinel',glyph: '☸', role: 'combat', cost: 30, moves: 1, atk: 3, def: 6, tech: 'supercon',
      desc: 'Heavy armor; holds the line.' },
    { id: 'tfoil',    name: 'Transport Foil', glyph: '⛴', role: 'sea',    cost: 24, moves: 4, atk: 0, def: 1, tech: 'flex', carrier: true,
      desc: 'Carries land units across the seas.' },
    { id: 'gfoil',    name: 'Gun Foil',       glyph: '⚓', role: 'sea',    cost: 28, moves: 4, atk: 5, def: 3, tech: 'flex',
      desc: 'Patrols and bombards the coasts.' },
    { id: 'chaos',    name: 'Chaos Trooper',  glyph: '☠', role: 'combat', cost: 40, moves: 1, atk: 8, def: 4, tech: 'fusion',
      desc: 'Fusion-era shock infantry.' },
    { id: 'needle',   name: 'Needlejet',      glyph: '✈', role: 'air',    cost: 44, moves: 8, atk: 10, def: 3, tech: 'doctrine',
      desc: 'Air superiority and deep strikes.' },
  ];

  // ---- FACILITIES (base buildings) -----------------------------------------
  // effect flags read by game.recalcBase / yields. maint = energy/turn.
  const FACILITIES = [
    { id: 'rectanks', name: 'Recycling Tanks',    cost: 20, maint: 0, tech: 'biogen',
      effect: { baseNut: 1, baseMin: 1, baseEnr: 1 }, desc: '+1 nutrient, mineral & energy at the base tile.' },
    { id: 'netnode',  name: 'Network Node',       cost: 30, maint: 1, tech: 'infonet',
      effect: { researchMul: 1.5 }, desc: '+50% research at this base.' },
    { id: 'reccommons',name:'Recreation Commons',  cost: 24, maint: 1, tech: 'psych',
      effect: { habSoft: 7 }, desc: 'Eases unrest; allows growth past size 7.' },
    { id: 'energybank',name:'Energy Bank',         cost: 30, maint: 1, tech: 'indecon',
      effect: { econMul: 1.5 }, desc: '+50% energy credits at this base.' },
    { id: 'creche',   name: 'Children’s Creche', cost: 24, maint: 1, tech: 'ethics',
      effect: { growthMul: 1.5 }, desc: '+50% growth; happier citizens.' },
    { id: 'perimeter',name: 'Perimeter Defense',  cost: 24, maint: 0, tech: 'physics',
      effect: { baseDef: 1.5 }, desc: '+50% defense for units in this base.' },
    { id: 'treefarm', name: 'Tree Farm',          cost: 40, maint: 2, tech: 'envecon',
      effect: { forestBonus: 1, econMul: 1.25 }, desc: 'Boosts forest yield and economy; eco-friendly.' },
    { id: 'habcomplex',name:'Habitation Complex',  cost: 40, maint: 2, tech: 'indauto',
      effect: { habSoft: 14 }, desc: 'Allows growth past size 14.' },
    { id: 'fusionlab',name: 'Fusion Lab',         cost: 60, maint: 3, tech: 'fusion',
      effect: { researchMul: 1.5, econMul: 1.25 }, desc: '+50% research, +25% economy.' },
    { id: 'skyhydro', name: 'Sky Hydroponics',    cost: 80, maint: 3, tech: 'orbital',
      effect: { baseNut: 3 }, desc: 'Orbital farms: +3 nutrients.' },
  ];

  // ---- TERRAFORMING ACTIONS (former orders) --------------------------------
  // work = base turns of former-effort. some need tech/terrain.
  const TERRAFORM = {
    road:    { name: 'Build Road',     work: 4,  glyph: '—' },
    farm:    { name: 'Farm',           work: 6,  glyph: '≡', land: true },
    mine:    { name: 'Mine',           work: 8,  glyph: '▲', land: true },
    solar:   { name: 'Solar Collector',work: 6,  glyph: '☼', land: true },
    forest:  { name: 'Plant Forest',   work: 8,  glyph: '♣', land: true },
    sensor:  { name: 'Sensor Array',   work: 6,  glyph: '◉' },
    clear:   { name: 'Remove Fungus',  work: 6,  glyph: '✖' },
    bore:    { name: 'Thermal Borehole',work: 18, glyph: '⊙', land: true, tech: 'ecology' },
    cond:    { name: 'Condenser',      work: 12, glyph: '☂', land: true, tech: 'ecology' },
  };

  // ---- lookup helpers -------------------------------------------------------
  const byId = (arr) => { const m = {}; arr.forEach(x => m[x.id] = x); return m; };

  global.DATA = {
    FACTIONS, TECHS, UNITS, FACILITIES, TERRAFORM,
    FAC: byId(FACTIONS), TECH: byId(TECHS), UNIT: byId(UNITS), FACIL: byId(FACILITIES),
  };
})(window);
