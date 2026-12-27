const Svg = ({ children, size = 20, ...props }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    {children}
  </svg>
);

export const IconLogo = (props) => (
  <Svg viewBox="0 0 64 64" fill="none" stroke="none" {...props}>
    <defs>
      <linearGradient id="mc-logo-g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#2ff3b5" />
        <stop offset="1" stopColor="#4aa8ff" />
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="16" fill="#0d1622" />
    <path d="M26 43.5a7 7 0 1 1-4-6.3V20.2l22-4.7v22.8a7 7 0 1 1-4-6.3V22.4l-14 3z" fill="url(#mc-logo-g)" />
  </Svg>
);

export const IconSearch = (props) => (
  <Svg {...props}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>
);
export const IconPlay = (props) => (
  <Svg fill="currentColor" stroke="none" {...props}><path d="M8 5.5v13l11-6.5z" /></Svg>
);
export const IconPause = (props) => (
  <Svg fill="currentColor" stroke="none" {...props}><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></Svg>
);
export const IconStop = (props) => (
  <Svg fill="currentColor" stroke="none" {...props}><rect x="6" y="6" width="12" height="12" rx="2" /></Svg>
);
export const IconNext = (props) => (
  <Svg fill="currentColor" stroke="none" {...props}><path d="M5 6v12l9-6z" /><rect x="16" y="6" width="3" height="12" rx="1" /></Svg>
);
export const IconPrev = (props) => (
  <Svg fill="currentColor" stroke="none" {...props}><path d="M19 6v12l-9-6z" /><rect x="5" y="6" width="3" height="12" rx="1" /></Svg>
);
export const IconVolume = (props) => (
  <Svg {...props}><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M16 9a4 4 0 0 1 0 6" /><path d="M18.5 6.5a8 8 0 0 1 0 11" /></Svg>
);
export const IconMute = (props) => (
  <Svg {...props}><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="m16 9 5 6M21 9l-5 6" /></Svg>
);
export const IconEqualizer = (props) => (
  <Svg {...props}>
    <path d="M5 4v5M5 15v5M12 4v2M12 12v8M19 4v8M19 18v2" />
    <rect x="3" y="9" width="4" height="6" rx="1.2" />
    <rect x="10" y="6" width="4" height="6" rx="1.2" />
    <rect x="17" y="12" width="4" height="6" rx="1.2" />
  </Svg>
);
export const IconSoundCloud = (props) => (
  <Svg {...props}>
    <path d="M4 15.5a3.5 3.5 0 0 1 1.2-6.8 5.5 5.5 0 0 1 10.6-1.2A3.8 3.8 0 0 1 19 15.5" />
    <path d="M8 16v-4M11 16V9M14 16v-5M17 16v-3" />
  </Svg>
);
export const IconArrowLeft = (props) => (
  <Svg {...props}><path d="M19 12H5" /><path d="m11 18-6-6 6-6" /></Svg>
);
export const IconHistory = (props) => (
  <Svg {...props}>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l3 2" />
  </Svg>
);
export const IconGrid = (props) => (
  <Svg {...props}>
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
  </Svg>
);
export const IconShelf = (props) => (
  <Svg {...props}>
    <rect x="3" y="6.5" width="5" height="11" rx="1.6" />
    <rect x="9.5" y="6.5" width="5" height="11" rx="1.6" />
    <rect x="16" y="6.5" width="5" height="11" rx="1.6" />
  </Svg>
);
export const IconMusic = (props) => (
  <Svg {...props}><path d="M9 18V5l10-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="16" cy="16" r="3" /></Svg>
);
export const IconQueue = (props) => (
  <Svg {...props}><path d="M4 6h16M4 12h10M4 18h7" /><path d="m17 15 3 3-3 3" /></Svg>
);
export const IconTrash = (props) => (
  <Svg {...props}><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" /></Svg>
);
export const IconExternal = (props) => (
  <Svg {...props}><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" /></Svg>
);
export const IconLink = (props) => (
  <Svg {...props}><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></Svg>
);
export const IconCopy = (props) => (
  <Svg {...props}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></Svg>
);
export const IconPlus = (props) => (
  <Svg {...props}><path d="M12 5v14M5 12h14" /></Svg>
);
export const IconRepeat = (props) => (
  <Svg {...props}><path d="m17 2 4 4-4 4" /><path d="M3 11V9a4 4 0 0 1 4-4h14" /><path d="m7 22-4-4 4-4" /><path d="M21 13v2a4 4 0 0 1-4 4H3" /></Svg>
);
export const IconShuffle = (props) => (
  <Svg {...props}><path d="M16 3h5v5" /><path d="M4 20 21 3" /><path d="M21 16v5h-5" /><path d="m15 15 6 6" /><path d="m4 4 5 5" /></Svg>
);
export const IconLogout = (props) => (
  <Svg {...props}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></Svg>
);
export const IconClose = (props) => (
  <Svg {...props}><path d="m6 6 12 12M18 6 6 18" /></Svg>
);
export const IconYoutube = (props) => (
  <Svg {...props}><rect x="2.5" y="5.5" width="19" height="13" rx="4" /><path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none" /></Svg>
);
export const IconDisc = (props) => (
  <Svg {...props}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" /></Svg>
);
export const IconSpark = (props) => (
  <Svg {...props}><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" /></Svg>
);
export const IconEye = (props) => (
  <Svg {...props}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></Svg>
);
export const IconEyeOff = (props) => (
  <Svg {...props}><path d="m3 3 18 18" /><path d="M10.6 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.2M6.5 6.7C3.7 8.4 2 12 2 12s3.5 7 10 7c1.5 0 2.8-.4 4-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></Svg>
);
export const IconCheck = (props) => (
  <Svg {...props}><path d="m5 12 4 4 10-10" /></Svg>
);
export const IconHeadphones = (props) => (
  <Svg {...props}><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="2" y="13" width="5" height="7" rx="2" /><rect x="17" y="13" width="5" height="7" rx="2" /></Svg>
);
export const IconDownload = (props) => (
  <Svg {...props}><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" /></Svg>
);
export const IconShare = (props) => (
  <Svg {...props}><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></Svg>
);
export const IconMore = (props) => (
  <Svg {...props}><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" /></Svg>
);
export const IconRefresh = (props) => (
  <Svg {...props}><path d="M20 11a8 8 0 0 0-14.9-4M4 4v5h5" /><path d="M4 13a8 8 0 0 0 14.9 4M20 20v-5h-5" /></Svg>
);
