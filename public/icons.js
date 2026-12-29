// The logo and weather icons, kept inside the page so image filters do not hide them.
const ICON_SHEET = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">
<symbol id="i-logo" viewBox="0 0 64 64"><circle cx="32" cy="32" r="31" fill="#fbfdfd"/><circle cx="32" cy="30" r="13" fill="#f4a640"/><path d="M1.500 37C14 26 24 34 33 38s18 2 29-5A31 31 0 0 1 1.500 37z" fill="#66753a"/><path d="M4 45c15-6 27-1 37 2s14 1 18-1A31 31 0 0 1 4 45z" fill="#10303b"/><path d="M47 9c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" fill="#1c7fa6"/></symbol>
<symbol id="i-sun" viewBox="0 0 48 48"><circle cx="24" cy="24" r="9" fill="#f4a640"/><path d="M24 5v6M24 37v6M5 24h6M37 24h6M10.500 10.500l4.300 4.300M33.200 33.200l4.300 4.300M37.500 10.500l-4.300 4.300M14.800 33.200l-4.300 4.300" stroke="#f4a640" stroke-width="3" stroke-linecap="round"/></symbol>
<symbol id="i-moon" viewBox="0 0 48 48"><path d="M30 8a17 17 0 1 0 10 25A15 15 0 0 1 30 8z" fill="#c9a24e"/></symbol>
<symbol id="i-part" viewBox="0 0 48 48"><circle cx="31" cy="17" r="9" fill="#f4a640"/><path d="M13 39a7 7 0 0 1 0-14 10 10 0 0 1 19-2 8 8 0 0 1 0 16z" fill="#86a5ae"/></symbol>
<symbol id="i-cloud" viewBox="0 0 48 48"><path d="M14 36a8 8 0 0 1 0-16 11 11 0 0 1 21-2 9 9 0 0 1 0 18z" fill="#86a5ae"/></symbol>
<symbol id="i-rain" viewBox="0 0 48 48"><path d="M14 32a8 8 0 0 1 0-16 11 11 0 0 1 21-2 9 9 0 0 1 0 18z" fill="#86a5ae"/><path d="M16 36l-2 7M25 36l-2 7M34 36l-2 7" stroke="#2f95bf" stroke-width="3" stroke-linecap="round"/></symbol>
<symbol id="i-storm" viewBox="0 0 48 48"><path d="M14 32a8 8 0 0 1 0-16 11 11 0 0 1 21-2 9 9 0 0 1 0 18z" fill="#86a5ae"/><path d="M26 26l-7 10h6l-3 9 9-12h-6l4-7z" fill="#f4a640"/></symbol>
<symbol id="i-snow" viewBox="0 0 48 48"><path d="M14 32a8 8 0 0 1 0-16 11 11 0 0 1 21-2 9 9 0 0 1 0 18z" fill="#86a5ae"/><g fill="#6db9da"><circle cx="15" cy="38" r="2.500"/><circle cx="24" cy="42" r="2.500"/><circle cx="33" cy="38" r="2.500"/></g></symbol>
<symbol id="i-fog" viewBox="0 0 48 48"><path d="M8 16h32M12 24h28M8 32h26" stroke="#86a5ae" stroke-width="4" stroke-linecap="round"/></symbol>
<symbol id="i-wind" viewBox="0 0 48 48"><path d="M6 19h24a5 5 0 1 0-5-6M6 27h32a5 5 0 1 1-5 6M6 35h16" fill="none" stroke="#86a5ae" stroke-width="4" stroke-linecap="round"/></symbol>
<symbol id="i-dust" viewBox="0 0 48 48"><circle cx="24" cy="18" r="8" fill="#e0b56c"/><path d="M8 30h32M12 37h26M8 23h7M33 23h7" stroke="#c39a59" stroke-width="4" stroke-linecap="round"/></symbol>
</svg>`;
document.body.prepend(document.importNode(new DOMParser().parseFromString(ICON_SHEET, 'image/svg+xml').documentElement, true));
