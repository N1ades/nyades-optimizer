const symbols = {
  upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  photo:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 4-6 5 7"/>',
  video:'<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  frames:'<rect x="3" y="4" width="14" height="13" rx="2"/><path d="M7 20h12a2 2 0 0 0 2-2V8M6 13l3-3 3 3 2-2"/>',
  book:'<path d="M3 5.5c3-1 6-1 9 1 3-2 6-2 9-1V19c-3-1-6-1-9 1-3-2-6-2-9-1zM12 7v13"/>',
  shield:'<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v2"/>',
  globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  monitor:'<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8m-4-3v3"/>',
  tune:'<path d="M3 6h7m4 0h7M3 12h11m4 0h3M3 18h3m4 0h11"/><circle cx="12" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
  box:'<path d="M5 8h14v12H5zM4 4h16v4H4zM10 12h4"/>',
  eye:'<path d="M2 12c2-3.5 5.5-7 10-7s8 3.5 10 7c-2 3.5-5.5 7-10 7s-8-3.5-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  chevron:'<path d="m8 10 4 4 4-4"/>',
  arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',
  chart:'<path d="M4 3v17h17m-14-6 4-4 3 2 5-6"/><circle cx="11" cy="10" r="1"/>',
  split:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>',
  swipe:'<path d="M12 3v18m-3-9H3m3-3-3 3 3 3m9-3h6m-3-3 3 3-3 3"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  play:'<path d="m8 5 11 7-11 7z"/>',
  pause:'<path d="M8 5v14m8-14v14"/>',
  target:'<circle cx="12" cy="12" r="7"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
  file:'<path d="M5 3h8l6 6v12H5zM13 3v6h6"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
  full:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5"/>',
  minus:'<path d="M5 12h14"/>',
  dots:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
}
export function icon(name, size = 17) {
  return `<svg aria-hidden="true" focusable="false" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${symbols[name] || ''}</svg>`
}
