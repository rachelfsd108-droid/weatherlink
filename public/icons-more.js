// Icons for the menu, clothing, activities and the newer pages, in the style of icons.js.
(() => {
  const Y = 'fill="var(--tint)" stroke="none"';
  const more = {
    radar: `<path ${Y} d="M24 24L38 12a19 19 0 0 1 5 12z"/><circle cx="24" cy="24" r="18"/><circle cx="24" cy="24" r="9"/><path d="M24 24L37 12"/>`,
    globe: `<circle ${Y} cx="24" cy="24" r="8"/><circle cx="24" cy="24" r="18"/><path d="M6 24h36M24 6c-14 12-14 24 0 36M24 6c14 12 14 24 0 36"/>`,
    trophy: `<path ${Y} d="M16 8h16v12a8 8 0 0 1-16 0z"/><path d="M14 7h20v13a10 10 0 0 1-20 0zM14 11H7c0 8 3 11 8 11M34 11h7c0 8-3 11-8 11M24 30v8M15 41h18"/>`,
    heart: `<path ${Y} d="M24 36L12 23c-4-8 8-14 12-5z"/><path d="M24 41L8 25C1 15 15 2 24 14 33 2 47 15 40 25z"/>`,
    mail: `<path ${Y} d="M10 14h28L24 26z"/><rect x="6" y="11" width="36" height="27" rx="4"/><path d="M7 14l17 14 17-14"/>`,
    question: `<circle cx="24" cy="24" r="18"/><path d="M18 19c0-8 12-8 12 0 0 5-6 5-6 10"/><circle ${Y} cx="24" cy="35" r="2.6"/>`,
    search: `<circle ${Y} cx="21" cy="21" r="7"/><circle cx="21" cy="21" r="13"/><path d="M31 31l11 11"/>`,
    up: `<path ${Y} d="M7 21h7v20H7z"/><path d="M14 21l8-15c5 0 6 4 4 12h11c4 0 5 3 4 6l-4 14c-1 2-2 3-5 3H14zM7 21h7v20H7z"/>`,
    down: `<path ${Y} d="M7 7h7v20H7z"/><path d="M14 27l8 15c5 0 6-4 4-12h11c4 0 5-3 4-6l-4-14c-1-2-2-3-5-3H14zM7 7h7v20H7z"/>`,
    eye: `<circle ${Y} cx="24" cy="24" r="6"/><path d="M4 24c10-18 30-18 40 0-10 18-30 18-40 0z"/><circle cx="24" cy="24" r="6"/>`,
    coat: `<path ${Y} d="M22 14h4v28h-4z"/><path d="M17 6l7 6 7-6 9 8 3 22h-7l-1-9v15H13V27l-1 9H5l3-22zM24 12v30M17 6v8M31 6v8"/>`,
    jacket: `<path ${Y} d="M22 13h4v25h-4z"/><path d="M17 7h14l9 6 3 20h-7l-1-9v14H13V24l-1 9H5l3-20zM17 7l7 6 7-6M24 13v25"/>`,
    sweater: `<path ${Y} d="M14 32h20v5H14z"/><path d="M18 8h12l10 6 3 19h-7l-2-9v14H14V24l-2 9H5l3-19zM18 8c1 6 11 6 12 0M14 32h20"/>`,
    longsleeve: `<path d="M18 8h12l9 5 5 20-6 2-4-13v18H14V22l-4 13-6-2 5-20zM18 8c2 5 10 5 12 0"/><circle ${Y} cx="24" cy="24" r="4"/>`,
    tshirt: `<path d="M17 9h14l11 7-5 9-4-2v17H15V23l-4 2-5-9zM17 9c2 6 12 6 14 0"/><circle ${Y} cx="24" cy="26" r="4"/>`,
    car: `<path ${Y} d="M14 14h20l4 9H10z"/><path d="M6 24l4-1 4-10h20l4 10 4 1v11H6zM10 23h28"/><circle cx="14" cy="36" r="4"/><circle cx="34" cy="36" r="4"/>`,
    run: `<circle ${Y} cx="30" cy="9" r="4.500"/><path d="M12 19l8-5 8 4-6 10 8 6v10M22 28l-4 8H8M28 18l4 6 7-1"/>`,
    bike: `<circle cx="12" cy="32" r="8"/><circle cx="36" cy="32" r="8"/><path d="M12 32l7-15h11l6 15M19 17l7 15h-14M26 32l5-15M16 13h6"/><circle ${Y} cx="26" cy="32" r="3"/>`,
    window: `<path ${Y} d="M12 11h11v26H12z"/><rect x="8" y="7" width="32" height="34" rx="3"/><path d="M24 7v34M8 24h32"/>`,
    heater: `<path ${Y} d="M9 22h30v14H9z"/><rect x="7" y="20" width="34" height="18" rx="4"/><path d="M15 20v18M24 20v18M33 20v18M12 38v4M36 38v4M15 14c-3-3 3-4 0-8M24 14c-3-3 3-4 0-8M33 14c-3-3 3-4 0-8"/>`,
    cool: `<rect x="6" y="9" width="36" height="15" rx="4"/><path ${Y} d="M11 17h18v3H11z"/><path d="M13 19h22M15 30c-3 4 3 5 0 10M24 30c-3 4 3 5 0 10M33 30c-3 4 3 5 0 10"/>`,
    picnic: `<path ${Y} d="M9 24h30v6H9z"/><path d="M7 22h34l-4 19H11zM12 22a12 13 0 0 1 24 0M18 28v7M24 28v7M30 28v7"/>`,
    fire: `<path ${Y} d="M24 34c-6 0-8-8 0-15 7 7 6 15 0 15z"/><path d="M24 36c-13 0-14-13-5-19 1-5 3-8 8-11-1 8 9 10 9 20 0 6-5 10-12 10zM10 42l28-4M10 38l28 4"/>`,
    swing: `<path d="M6 41L14 7h20l8 34M18 7v22M30 7v22"/><path ${Y} d="M15 28h18v5H15z"/><path d="M15 30h18"/>`,
    stars: `<path ${Y} d="M20 8l4 9 10 1-8 6 3 10-9-6-9 6 3-10-8-6 10-1z"/><path d="M20 8l4 9 10 1-8 6 3 10-9-6-9 6 3-10-8-6 10-1zM38 30v10M33 35h10"/>`,
    satellite: `<path ${Y} d="M19 19h10v10H19z"/><path d="M19 19h10v10H19zM19 24L7 36M29 24l12-12M4 33l6 6M38 9l6 6M24 29v5a5 5 0 0 0 5 5M24 34a9 9 0 0 0 10 9"/>`,
    snowman: `<path ${Y} d="M23 17l8 2-8 2z"/><circle cx="24" cy="17" r="8"/><circle cx="24" cy="33" r="11"/><path d="M17 9h14M20 9V4h8v5M13 30L5 24M35 30l8-6M24 30v.1M24 36v.1"/>`,
    warm: `<path ${Y} d="M15 24h4v12h-4z"/><path d="M12 28V10a5 5 0 0 1 10 0v18a9 9 0 1 1-10 0zM30 20l6-8 6 8M36 12v22"/>`,
    book: `<path ${Y} d="M10 12h12v24H10z"/><path d="M24 13C18 8 11 8 6 10v28c5-2 12-2 18 3 6-5 13-5 18-3V10c-5-2-12-2-18 3zM24 13v28"/>`,
    rainbow: `<path d="M5 36a19 19 0 0 1 38 0M12 36a12 12 0 0 1 24 0"/><path ${Y} d="M19 36a5 5 0 0 1 10 0z"/>`,
    page: `<path ${Y} d="M15 13h12v8H15z"/><path d="M10 5h20l9 9v29H10zM29 5v10h10M16 27h16M16 34h16"/>`,
    add: `<circle ${Y} cx="24" cy="24" r="9"/><circle cx="24" cy="24" r="18"/><path d="M24 15v18M15 24h18"/>`,
    undo: `<path ${Y} d="M18 28h14v8H18z"/><path d="M17 8L7 17l10 9M8 17h20a11 11 0 0 1 0 23H14"/>`,
    access: `<circle ${Y} cx="24" cy="13" r="3.500"/><circle cx="24" cy="24" r="19"/><circle cx="24" cy="13" r="3"/><path d="M13 19.500l11 2.500 11-2.500M24 22v7l-5 10M24 29l5 10"/>`,
    bolt: `<path ${Y} d="M27 5L11 27h10l-3 16 18-24H25z"/><path d="M27 5L11 27h10l-3 16 18-24H25z"/>`,
    layout: `<path ${Y} d="M8 8h32v10H8z"/><rect x="7" y="7" width="34" height="34" rx="4"/><path d="M7 18h34M22 18v23"/>`,
  };
  const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(more).map(([id, d]) =>
    `<symbol id="i-${id}" viewBox="0 0 48 48"><g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${d}</g></symbol>`).join('')}</svg>`;
  document.body.prepend(document.importNode(new DOMParser().parseFromString(sheet, 'image/svg+xml').documentElement, true));
})();
