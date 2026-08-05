// Hand-drawn line icons matching the SF Symbols weight (1.75 stroke, round
// caps) instead of pulling an icon library — keeps the bundle small and the
// style perfectly consistent with the rest of the system.
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
}

const Icon = ({ children, size = 22, className, ...rest }) => (
  <svg {...base} width={size} height={size} className={className} aria-hidden="true" {...rest}>
    {children}
  </svg>
)

export const HomeIcon = (p) => <Icon {...p}><path d="M4 11.5 12 4l8 7.5" /><path d="M6 10v9a1 1 0 0 0 1 1h3v-6h4v6h3a1 1 0 0 0 1-1v-9" /></Icon>
export const CompassIcon = (p) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M15.3 8.7 13.4 13.4 8.7 15.3l1.9-4.7z" /></Icon>
export const PlusCircleIcon = (p) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></Icon>
export const BookmarkIcon = ({ filled, ...p }) => <Icon {...p}><path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4Z" fill={filled ? 'currentColor' : 'none'} /></Icon>
export const UserIcon = (p) => <Icon {...p}><circle cx="12" cy="8.2" r="3.4" /><path d="M4.8 20c1.3-3.4 4-5 7.2-5s5.9 1.6 7.2 5" /></Icon>
export const SearchIcon = (p) => <Icon {...p}><circle cx="10.8" cy="10.8" r="6.3" /><path d="m20 20-4.35-4.35" /></Icon>
export const SunIcon = (p) => <Icon {...p}><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2.3M12 19.2v2.3M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.3M19.2 12h2.3M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6" /></Icon>
export const MoonIcon = (p) => <Icon {...p}><path d="M20 14.3A8.5 8.5 0 1 1 9.7 4a6.8 6.8 0 0 0 10.3 10.3Z" /></Icon>
export const HeartIcon = ({ filled, ...p }) => <Icon {...p}><path d="M12 20.2S3.8 15.2 3.8 9.4A4.6 4.6 0 0 1 12 6.6a4.6 4.6 0 0 1 8.2 2.8c0 5.8-8.2 10.8-8.2 10.8Z" fill={filled ? 'currentColor' : 'none'} /></Icon>
export const ShareIcon = (p) => <Icon {...p}><circle cx="18" cy="5" r="2.4" /><circle cx="6" cy="12" r="2.4" /><circle cx="18" cy="19" r="2.4" /><path d="m8.1 10.8 7.8-4.3M8.1 13.2l7.8 4.3" /></Icon>
export const EyeIcon = (p) => <Icon {...p}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.6" /></Icon>
export const MessageIcon = (p) => <Icon {...p}><path d="M4 5.5h16v11H9.5L5 20v-3.5H4Z" /></Icon>
export const ChevronLeftIcon = (p) => <Icon {...p}><path d="m15 5-7 7 7 7" /></Icon>
export const ChevronDownIcon = (p) => <Icon {...p}><path d="m5 8.5 7 7 7-7" /></Icon>
export const XIcon = (p) => <Icon {...p}><path d="m6 6 12 12M18 6 6 18" /></Icon>
export const CheckIcon = (p) => <Icon {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon>
