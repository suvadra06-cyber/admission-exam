// Two-tone pictures for the new home: a soft fill of the colour with a solid outline and one solid part
const DUO = {
  bolt: '<path d="M13.5 2.5 4.5 13.5h6.5L9.5 21.5l9.5-11.5h-6.5z" class="f"/><path d="M13.5 2.5 4.5 13.5h6.5L9.5 21.5l9.5-11.5h-6.5z"/><circle cx="19" cy="4.5" r="1.6" class="s"/>',
  chapter: '<path d="M3 5.5c3-1.2 6-1 9 1v14c-3-2-6-2.2-9-1z" class="f"/><path d="M12 6.5c3-2 6-2.2 9-1v14c-3-1-6-.8-9 1z" class="s"/><path d="M3 5.5c3-1.2 6-1 9 1v14c-3-2-6-2.2-9-1zM12 6.5c3-2 6-2.2 9-1v14c-3-1-6-.8-9 1"/>',
  sliders: '<rect x="2.5" y="3.5" width="19" height="17" rx="4" class="f"/><path d="M6 8.5h12M6 15.5h12"/><circle cx="10" cy="8.5" r="2.4" class="s"/><circle cx="15" cy="15.5" r="2.4" class="s"/>',
  notebook: '<rect x="5" y="3" width="14.5" height="18" rx="2.5" class="f"/><rect x="5" y="3" width="14.5" height="18" rx="2.5"/><path d="M9 3v18M12 10l4.5 4.5M16.5 10 12 14.5"/><rect x="3" y="6.5" width="3.5" height="2.6" rx="1" class="s"/><rect x="3" y="14.5" width="3.5" height="2.6" rx="1" class="s"/>',
  paper: '<path d="M6 2.5h8.5L19 7v14.5H6z" class="f"/><path d="M6 2.5h8.5L19 7v14.5H6zM14.5 2.5V7H19M9 12h7M9 15.5h5"/><path d="M17 15.5l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1z" class="s"/>',
  exam: '<rect x="4.5" y="4" width="15" height="17.5" rx="3" class="f"/><rect x="4.5" y="4" width="15" height="17.5" rx="3"/><rect x="8.5" y="2.5" width="7" height="3.5" rx="1.2" class="s"/><path d="M8.5 13.2l2.4 2.4 4.6-4.8"/>',
  target: '<circle cx="11" cy="13" r="8.5" class="f"/><circle cx="11" cy="13" r="8.5"/><circle cx="11" cy="13" r="4.8"/><circle cx="11" cy="13" r="1.6" class="s"/><path d="M11 13l8.5-8.5M16.5 4.5h3v3"/>',
  books: '<rect x="3.5" y="5" width="5" height="15.5" rx="1.2" class="f"/><rect x="3.5" y="5" width="5" height="15.5" rx="1.2"/><rect x="9.5" y="3" width="5" height="17.5" rx="1.2" class="s"/><path d="M15.8 6.6l4.2-1.2 3.6 14-4.2 1.2z" class="f"/><path d="M15.8 6.6l4.2-1.2 3.6 14-4.2 1.2zM5.5 9h1M11.5 7h1"/>',
  bars: '<rect x="3.5" y="13" width="4.5" height="7.5" rx="1.2" class="f"/><rect x="3.5" y="13" width="4.5" height="7.5" rx="1.2"/><rect x="9.8" y="8.5" width="4.5" height="12" rx="1.2" class="f"/><rect x="9.8" y="8.5" width="4.5" height="12" rx="1.2"/><rect x="16" y="3.5" width="4.5" height="17" rx="1.2" class="s"/>',
  flame: '<path d="M12 21.5c-4 0-7-2.7-7-6.5 0-3.6 2.6-5.6 4-8.5.5 1.9 1.5 3 2.6 3.6C12 7 13 4.3 15 2.5c.3 3.2 4 6.3 4 11.6 0 4.2-3 7.4-7 7.4z" class="f"/><path d="M12 21.5c-4 0-7-2.7-7-6.5 0-3.6 2.6-5.6 4-8.5.5 1.9 1.5 3 2.6 3.6C12 7 13 4.3 15 2.5c.3 3.2 4 6.3 4 11.6 0 4.2-3 7.4-7 7.4z"/><path d="M12 21.5c-1.9 0-3.2-1.3-3.2-3.1 0-2 1.8-3 3.2-5 1.4 2 3.2 3 3.2 5 0 1.8-1.3 3.1-3.2 3.1z" class="s"/>',
  trophy: '<path d="M7.5 3.5h9v6.5a4.5 4.5 0 0 1-9 0z" class="f"/><path d="M7.5 3.5h9v6.5a4.5 4.5 0 0 1-9 0zM7.5 5.5H4V7a3.5 3.5 0 0 0 3.5 3.5M16.5 5.5H20V7a3.5 3.5 0 0 1-3.5 3.5M12 14.5v3.5"/><rect x="7.5" y="18" width="9" height="3" rx="1" class="s"/>',
  flask: '<path d="M10.5 3.5V10L5 18.5a1.5 1.5 0 0 0 1.3 2.2h11.4a1.5 1.5 0 0 0 1.3-2.2L13.5 10V3.5" class="f"/><path d="M9.5 3.5h5M10.5 3.5V10L5 18.5a1.5 1.5 0 0 0 1.3 2.2h11.4a1.5 1.5 0 0 0 1.3-2.2L13.5 10V3.5"/><path d="M7.6 14.5h8.8l2.3 4a1.5 1.5 0 0 1-1.3 2.2H6.6a1.5 1.5 0 0 1-1.3-2.2z" class="s"/>',
  spark: '<path d="M11 3.5l2 5.6 5.6 2-5.6 2L11 18.6l-2-5.5-5.6-2 5.6-2z" class="f"/><path d="M11 3.5l2 5.6 5.6 2-5.6 2L11 18.6l-2-5.5-5.6-2 5.6-2z"/><path d="M18.5 15l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9z" class="s"/>',
  redo: '<circle cx="12" cy="12.5" r="8.5" class="f"/><path d="M4.5 12.5a7.5 7.5 0 1 0 2.2-5.3L4 10"/><path d="M4 5v5h5"/><circle cx="12" cy="12.5" r="2" class="s"/>',
  duel: '<circle cx="8" cy="8" r="3.5" class="f"/><circle cx="8" cy="8" r="3.5"/><circle cx="16.5" cy="9.5" r="3" class="s"/><path d="M2 20a6 6 0 0 1 12 0M12.5 19.5a5 5 0 0 1 9.5-2"/>',
};
export function duo(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'duo'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = DUO[name] || DUO.exam;
  return s;
}
