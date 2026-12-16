// SPDX-License-Identifier: AGPL-3.0-only
// The app's line icons (AWK-38): 24px, stroke 1.6, in the text's colour; the sidebar and Help (W72g) use them.
import type { ReactNode } from "react";

export const icon = (paths: ReactNode) => (
  <svg className="shell-icon" viewBox="0 0 24 24" aria-hidden="true">
    {paths}
  </svg>
);

export const icons = {
  surveys: icon(<><rect x="4" y="3" width="16" height="18" rx="1" /><path d="M8 8h8M8 12h8M8 16h5" /></>),
  templates: icon(<><rect x="4" y="3" width="12" height="15" rx="1" /><path d="M8 21h12V7" /></>),
  organisation: icon(<path d="M4 21V4h10v17M14 9h6v12M3 21h18M7 8h3M7 12h3M7 16h3" />),
  members: icon(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M21.5 20a6.5 6.5 0 0 0-4.5-6.2" /></>),
  contacts: icon(<><rect x="5" y="3" width="14" height="18" rx="1" /><circle cx="12" cy="10" r="2.6" /><path d="M8 17a4 4 0 0 1 8 0M3 7h2M3 12h2M3 17h2" /></>),
  connections: icon(<><circle cx="6" cy="12" r="3" /><circle cx="18" cy="6" r="3" /><circle cx="18" cy="18" r="3" /><path d="M8.7 10.7l6.6-3.4M8.7 13.3l6.6 3.4" /></>),
  signIn: icon(<><rect x="5" y="11" width="14" height="10" rx="1" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>),
  look: icon(<><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" /></>),
  messages: icon(<><rect x="3" y="5" width="18" height="14" rx="1" /><path d="M3 6l9 7 9-7" /></>),
  domains: icon(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>),
  developers: icon(<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />),
  organisations: icon(<><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></>),
  administrators: icon(<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" />),
  installation: icon(<path d="M3 12h4l3-8 4 16 3-8h4" />),
  audit: icon(<path d="M9 4h6v3H9zM7 5.5H5V21h14V5.5h-2M8.5 12l2 2 4-4M8.5 17h7" />),
  backups: icon(<><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></>),
  diagnostics: icon(<path d="M4 17a8 8 0 1 1 16 0M12 17l4-5" />),
  back: icon(<path d="M15 5l-7 7 7 7" />),
  // Help (AWK-128, W72g): the survey's places, tasks and links.
  globe: icon(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>),
  plus: icon(<><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M12 8v8M8 12h8" /></>),
  sliders: icon(<><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>),
  branch: icon(<><circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="9" r="2" /><path d="M6 7v10M18 11c0 4-6 3-11 6" /></>),
  play: icon(<path d="M7 4l13 8-13 8z" />),
  send: icon(<path d="M3 11l18-8-8 18-2-8z" />),
  target: icon(<><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></>),
  search: icon(<><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></>),
  check: icon(<path d="M5 12l5 5 9-10" />),
  map: icon(<><rect x="3" y="4" width="18" height="16" rx="1" /><path d="M9 4v16M3 10h6" /></>),
  keyboard: icon(<><rect x="2" y="6" width="20" height="12" rx="1" /><path d="M6 10h1M10 10h1M14 10h1M18 10h1M7 14h10" /></>),
  spark: icon(<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6" />),
  book: icon(<path d="M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2zM4 21V5" />),
  bell: icon(<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4" />),
  bulb: icon(<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" />),
  chart: icon(<path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6" />),
  gear: icon(<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></>),
  filter: icon(<path d="M4 5h16l-6 7v6l-4 2v-8z" />),
  download: icon(<path d="M12 4v11M7 10l5 5 5-5M5 20h14" />),
  upload: icon(<path d="M12 20V9M7 14l5-5 5 5M5 4h14" />),
  key: icon(<><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M17 6l3 3" /></>),
  trash: icon(<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14" />),
  copy: icon(<><rect x="8" y="8" width="12" height="12" rx="1" /><path d="M16 8V4H4v12h4" /></>),
  eye: icon(<><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>),
  link: icon(<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1" />),
  list: icon(<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />),
  pencil: icon(<path d="M4 20l4-1 11-11-3-3L5 16zM14 6l3 3" />),
  flag: icon(<path d="M5 21V4M5 4h11l-2 4 2 4H5" />),
  clock: icon(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  help: icon(<><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17h.01" /></>),
};

export type IconName = keyof typeof icons;
