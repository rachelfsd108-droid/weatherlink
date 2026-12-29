// The logo and weather icons, kept inside the page so image filters do not hide them.
const ICON_SHEET = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">
<symbol id="i-logo" viewBox="0 0 120 120"><circle cx="60" cy="60" r="60" fill="#fff"/><g transform="translate(6 11.500) scale(.9)"><defs><linearGradient id="lg-a" x1="0" x2="1"><stop offset="0" stop-color="#0b3a82"/><stop offset=".5" stop-color="#1187dc"/><stop offset="1" stop-color="#5fd0ff"/></linearGradient><radialGradient id="lg-s" cx=".5" cy="1" r="1"><stop offset="0" stop-color="#ffe873"/><stop offset="1" stop-color="#fbb01c"/></radialGradient></defs>
<path d="M10 57A50 50 0 0 1 108 45" fill="none" stroke="url(#lg-a)" stroke-width="4"/>
<path d="M86.8 30.3L89.8 26.9M75.0 22.9L76.7 18.7M45.0 22.9L43.3 18.7M33.2 30.3L30.2 26.9M24.7 41.2L20.7 39.1M20.2 55.8L15.7 55.3M60 6V19" fill="none" stroke="#0e4c98" stroke-width="2.600" stroke-linecap="round"/>
<path d="M87.0 58.6L97.4 53.4L85.8 52.1zM84.9 49.5L90.3 42.5L81.6 43.8zM79.7 41.6L84.4 30.9L74.7 37.4zM72.3 35.9L72.0 27.1L66.1 33.7zM63.3 33.2L60.0 22.0L56.7 33.2zM53.9 33.7L48.0 27.1L47.7 35.9zM45.3 37.4L35.6 30.9L40.3 41.6zM38.4 43.8L29.7 42.5L35.1 49.5zM34.2 52.1L22.6 53.4L33.0 58.6z" fill="#fcc21f"/><path d="M36 60a24 24 0 0 1 48 0z" fill="url(#lg-s)"/>
<path d="M69 60a8 8 0 0 1 2-15.500 13.500 13.500 0 0 1 25-3.500 10 10 0 0 1 10 19z" fill="#fff" stroke="#fff" stroke-width="7.500" stroke-linejoin="round"/><path d="M69 60a8 8 0 0 1 2-15.500 13.500 13.500 0 0 1 25-3.500 10 10 0 0 1 10 19z" fill="#eef8ff" stroke="#1187dc" stroke-width="3.400" stroke-linejoin="round"/>
<path d="M2 61.500H118" stroke="#0e4c98" stroke-width="3.600" stroke-linecap="round"/>
<path d="M30 70c16-8 30 4 44 2s18-7 32-4c-14 0-18 8-32 9s-28-10-44-7z" fill="#0e4c98"/><path d="M40 79c13-6 24 4 36 2s12-5 20-4c-9 2-12 8-22 8s-20-9-34-6z" fill="#1187dc"/></g></symbol>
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
