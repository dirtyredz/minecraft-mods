export const isLegacyDataPath = name => /^data\/[^/]+\/(?:(?:recipes|advancements|loot_tables|structures)\/|tags\/(?:items|blocks|entity_types|fluids|game_events)\/)/.test(name);

export function dataId(name) {
  const match = /^data\/([^/]+)\/(.+)\.(json|nbt)$/.exec(name);
  if (!match) return null;
  const parts = match[2].split('/');
  const singular = { recipes: 'recipe', advancements: 'advancement', loot_tables: 'loot_table',
    structures: 'structure', items: 'item', blocks: 'block', entity_types: 'entity_type',
    fluids: 'fluid', game_events: 'game_event' };
  parts[0] = singular[parts[0]] ?? parts[0];
  if (parts[0] === 'tags') parts[1] = singular[parts[1]] ?? parts[1];
  // Explicit loader registry migration; registry entry names remain unchanged.
  if (parts[0] === 'forge' && ['biome_modifier', 'structure_modifier'].includes(parts[1])) parts[0] = 'neoforge';
  const namespace = match[1] === 'forge' && parts[0] === 'loot_modifiers' ? 'neoforge' : match[1];
  const depth = parts[0] === 'tags' && parts[1] === 'worldgen' ? 3
    : ['tags', 'worldgen', 'neoforge'].includes(parts[0]) ? 2 : 1;
  return { kind: parts.slice(0, depth).join('/'), id: `${namespace}:${parts.slice(depth).join('/')}` };
}
