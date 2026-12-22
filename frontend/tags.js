// SQLite matches tag names exactly. Keep an existing spelling when filtering
// or editing older images, and use NSFW for newly created tags.
function isNsfwTag(name) {
  return String(name).trim().toUpperCase() === 'NSFW';
}

function tagClass(name) {
  return isNsfwTag(name) ? ' tag-nsfw' : '';
}

function nsfwFirst(a, b) {
  return Number(isNsfwTag(b.name ?? b)) - Number(isNsfwTag(a.name ?? a));
}

function galleryTags(tags) {
  const ordered = [...tags].sort(nsfwFirst);
  if (!isNsfwTag(ordered[0]?.name)) ordered.unshift({name: 'NSFW', count: 0});
  return ordered;
}

function normalizeTag(raw) {
  const name = String(raw || '').replace(/,/g, '').trim();
  if (!isNsfwTag(name)) return name;
  return allTags.find(t => t.name === name)?.name
    || allTags.find(t => isNsfwTag(t.name))?.name
    || 'NSFW';
}

function parseFilterTag(raw) {
  const value = String(raw || '').trim();
  const exclude = value.startsWith('!');
  return {tag: normalizeTag(exclude ? value.slice(1) : value), exclude};
}

function mktag(name, count, on, excluded = false) {
  const el = document.createElement('div');
  el.className = 'tag' + tagClass(name) + (on ? ' on' : '') + (excluded ? ' exclude on' : '');
  el.dataset.tag = name;
  el.textContent = name;
  if (count != null) {
    const badge = document.createElement('span');
    badge.className = 'tag-count';
    badge.textContent = count;
    el.appendChild(badge);
  }
  return el;
}
