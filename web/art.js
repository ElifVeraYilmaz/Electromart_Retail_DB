'use strict';
/* Flat SVG product illustrations, picked from the product's category so new products get one too. */

const ART_BG = { 1: '#E3EBFA', 4: '#ECE5FA', 7: '#E0ECF7', 9: '#DFF1E7', 11: '#FAEBE0' };
const C = { ink: '#1E3354', mid: '#3F5F8C', soft: '#8FB0DB', pale: '#C9DAF0', lime: '#F26A1F', white: '#F7F9FC' };

const ART = {
  phone: `<rect x="76" y="14" width="48" height="96" rx="10" fill="${C.ink}"/><rect x="80" y="20" width="40" height="82" rx="6" fill="url(#g)"/><rect x="93" y="23" width="14" height="4" rx="2" fill="${C.ink}"/>`,
  tablet: `<rect x="52" y="20" width="96" height="76" rx="9" fill="${C.ink}"/><rect x="57" y="25" width="86" height="66" rx="5" fill="url(#g)"/><circle cx="100" cy="22.5" r="1.4" fill="${C.soft}"/>`,
  tv: `<rect x="34" y="16" width="132" height="78" rx="5" fill="${C.ink}"/><rect x="38" y="20" width="124" height="70" rx="2" fill="url(#g)"/><rect x="94" y="94" width="12" height="12" fill="${C.mid}"/><rect x="72" y="105" width="56" height="5" rx="2.5" fill="${C.ink}"/>`,
  headphones: `<path d="M64 80 V64 a36 36 0 0 1 72 0 V80" fill="none" stroke="${C.ink}" stroke-width="9" stroke-linecap="round"/><rect x="54" y="68" width="24" height="40" rx="11" fill="${C.mid}"/><rect x="122" y="68" width="24" height="40" rx="11" fill="${C.mid}"/><rect x="60" y="76" width="9" height="24" rx="4.5" fill="${C.soft}"/><rect x="131" y="76" width="9" height="24" rx="4.5" fill="${C.soft}"/>`,
  earbuds: `<rect x="66" y="52" width="68" height="54" rx="22" fill="${C.white}"/><path d="M66 74 h68" stroke="${C.pale}" stroke-width="2"/><circle cx="100" cy="88" r="2.5" fill="${C.lime}"/><g fill="${C.white}" stroke="${C.pale}" stroke-width="1.5"><circle cx="78" cy="34" r="10"/><rect x="74" y="34" width="7" height="20" rx="3.5"/><circle cx="122" cy="34" r="10"/><rect x="119" y="34" width="7" height="20" rx="3.5"/></g>`,
  laptop: `<rect x="50" y="18" width="100" height="68" rx="6" fill="${C.ink}"/><rect x="55" y="23" width="90" height="58" rx="3" fill="url(#g)"/><path d="M36 90 h128 l-8 12 h-112 z" fill="${C.mid}"/><rect x="90" y="90" width="20" height="3" rx="1.5" fill="${C.ink}"/>`,
  console: `<path d="M64 14 q8 -2 10 6 v84 q-2 8 -10 6 q-8 -2 -8 -10 v-76 q0 -8 8 -10z" fill="${C.white}"/><rect x="74" y="16" width="22" height="94" rx="4" fill="${C.ink}"/><path d="M106 14 q-8 -2 -10 6 v84 q2 8 10 6 q8 -2 8 -10 v-76 q0 -8 -8 -10z" fill="${C.white}"/><rect x="122" y="80" width="46" height="26" rx="13" fill="${C.white}"/><circle cx="135" cy="93" r="4" fill="${C.ink}"/><circle cx="155" cy="93" r="4" fill="${C.ink}"/><circle cx="85" cy="30" r="2.5" fill="${C.lime}"/>`,
  handheld: `<rect x="40" y="38" width="22" height="56" rx="10" fill="#4FA3E3"/><rect x="138" y="38" width="22" height="56" rx="10" fill="#E8604C"/><rect x="60" y="38" width="80" height="56" rx="4" fill="${C.ink}"/><rect x="66" y="44" width="68" height="44" rx="2" fill="url(#g)"/><circle cx="51" cy="54" r="4" fill="${C.ink}"/><circle cx="149" cy="76" r="4" fill="${C.ink}"/>`,
  vacuum: `<rect x="96" y="10" width="7" height="80" rx="3.5" fill="${C.mid}"/><rect x="84" y="20" width="32" height="30" rx="12" fill="#9B6CD8"/><circle cx="100" cy="35" r="7" fill="${C.lime}"/><rect x="70" y="88" width="60" height="18" rx="9" fill="${C.ink}"/><rect x="76" y="100" width="48" height="4" rx="2" fill="${C.lime}"/>`,
  airfryer: `<rect x="62" y="18" width="76" height="90" rx="24" fill="${C.ink}"/><rect x="70" y="62" width="60" height="36" rx="10" fill="${C.mid}"/><rect x="88" y="74" width="24" height="6" rx="3" fill="${C.ink}"/><circle cx="100" cy="40" r="11" fill="${C.white}"/><path d="M100 40 l6 -6" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/><circle cx="100" cy="40" r="2" fill="${C.lime}"/>`,
  box: `<path d="M60 44 l40 -20 l40 20 v44 l-40 20 l-40 -20z" fill="${C.mid}"/><path d="M60 44 l40 20 l40 -20 M100 64 v44" fill="none" stroke="${C.ink}" stroke-width="3"/>`,
};

function artKind(p) {
  const n = p.product_name.toLowerCase();
  if (/airpods|buds/.test(n)) return 'earbuds';
  if (/switch|deck/.test(n)) return 'handheld';
  const byCat = { 2: 'phone', 1: 'phone', 3: 'tablet', 5: 'tv', 4: 'tv', 6: 'headphones', 7: 'laptop', 8: 'laptop', 9: 'console', 10: 'console', 12: 'vacuum', 11: 'vacuum', 13: 'airfryer' };
  return byCat[p.category_id] || byCat[rootCategory(p.category_id)] || 'box';
}
function rootCategory(id) {
  let c = getCategory(id);
  while (c && c.parent_category_id) c = getCategory(c.parent_category_id);
  return c ? c.category_id : null;
}
function artBg(p) { return ART_BG[rootCategory(p.category_id)] || '#E8ECF2'; }

let artSeq = 0;
function productArt(p) {
  const id = 'ag' + (++artSeq); // unique gradient id per inline SVG
  return `<svg viewBox="0 0 200 124" role="img" aria-label="${esc(p.product_name)}">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.soft}"/><stop offset="1" stop-color="${C.pale}"/></linearGradient></defs>
    <ellipse cx="100" cy="116" rx="58" ry="5" fill="${C.ink}" opacity=".08"/>${ART[artKind(p)].replace(/url\(#g\)/g, `url(#${id})`)}</svg>`;
}
