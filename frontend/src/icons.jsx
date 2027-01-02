// Hand-drawn line icons matching the SF Symbols weight (1.75 stroke, round
// caps) instead of pulling an icon library. This keeps the bundle small and the
// style perfectly consistent with the rest of the system.
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
}

const Icon = ({ children, size = 24, className, ...rest }) => (
  <svg {...base} width={size} height={size} className={className} aria-hidden="true" {...rest}>
    {children}
  </svg>
)

export const MenuIcon = (p) => <Icon {...p}><path d="M4 8h16" /><path d="M4 16h16" /></Icon>
export const HomeIcon = (p) => <Icon {...p}><path d="M4 11.5 12 4l8 7.5" /><path d="M6 10v9a1 1 0 0 0 1 1h3v-6h4v6h3a1 1 0 0 0 1-1v-9" /></Icon>
export const CompassIcon = (p) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M15.3 8.7 13.4 13.4 8.7 15.3l1.9-4.7z" /></Icon>
export const PlusCircleIcon = (p) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></Icon>
export const BookmarkIcon = ({ filled, ...p }) => <Icon {...p}><path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4Z" fill={filled ? 'currentColor' : 'none'} /></Icon>
export const UserIcon = (p) => <Icon {...p}><circle cx="12" cy="8.2" r="3.4" /><path d="M4.8 20c1.3-3.4 4-5 7.2-5s5.9 1.6 7.2 5" /></Icon>
export const SearchIcon = (p) => <Icon {...p}><circle cx="10.8" cy="10.8" r="6.3" /><path d="m20 20-4.35-4.35" /></Icon>
// One shape that changes from a sun to a moon.
export const ThemeIcon = ({ moon, size = 20 }) => (
  <Icon size={size} className={'theme-icon' + (moon ? ' moon' : '')}>
    <mask id="theme-bite" stroke="none"><path d="M0 0h24v24H0z" fill="white" /><circle className="theme-shadow" cx="17" cy="7.5" r="7" fill="black" /></mask>
    <circle className="theme-body" cx="12" cy="12" r="8.5" fill="currentColor" stroke="none" mask="url(#theme-bite)" />
    <path className="theme-rays" d="M12 2.5v2.3M12 19.2v2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M2.5 12h2.3M19.2 12h2.3M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
  </Icon>
)
const HEART = 'M12 20.2S3.8 15.2 3.8 9.4A4.6 4.6 0 0 1 12 6.6a4.6 4.6 0 0 1 8.2 2.8c0 5.8-8.2 10.8-8.2 10.8Z'
export const HeartIcon = ({ filled, ...p }) => <Icon {...p}><path d={HEART} /><path className={'heart-fill' + (filled ? ' on' : '')} d={HEART} fill="currentColor" /></Icon>
export const ShareIcon = (p) => <Icon {...p}><circle cx="18" cy="5" r="2.4" /><circle cx="6" cy="12" r="2.4" /><circle cx="18" cy="19" r="2.4" /><path d="m8.1 10.8 7.8-4.3M8.1 13.2l7.8 4.3" /></Icon>
export const EyeIcon = (p) => <Icon {...p}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.6" /></Icon>
export const MessageIcon = (p) => <Icon {...p}><path d="M4 5.5h16v11H9.5L5 20v-3.5H4Z" /></Icon>
export const ChevronLeftIcon = (p) => <Icon {...p}><path d="m15 5-7 7 7 7" /></Icon>
export const ChevronRightIcon = (p) => <Icon {...p}><path d="m9 5 7 7-7 7" /></Icon>
export const ChevronDownIcon = (p) => <Icon {...p}><path d="m5 8.5 7 7 7-7" /></Icon>
export const XIcon = (p) => <Icon {...p}><path d="m6 6 12 12M18 6 6 18" /></Icon>
export const CheckIcon = (p) => <Icon {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon>
export const MoreIcon = (p) => <Icon {...p}><path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" strokeLinecap="round" /></Icon>
export const PlusIcon = (p) => <Icon {...p}><path d="M12 5v14M5 12h14" /></Icon>
export const StarIcon = ({ filled, ...p }) => <Icon {...p}><path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8Z" fill={filled ? 'currentColor' : 'none'} /></Icon>
export const HelpIcon = (p) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2.9-1.2 1.8M12 16.6v.1" /></Icon>
export const BellIcon = (p) => <Icon {...p}><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15Z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" /></Icon>
export const ChartIcon = (p) => <Icon {...p}><path d="M5 20v-7M12 20V5M19 20v-10" /></Icon>
export const TagIcon = (p) => <Icon {...p}><path d="M20 13 13 20l-9-9V4h7Z" /><circle cx="8" cy="8" r="1" /></Icon>
export const SwapIcon = (p) => <Icon {...p}><path d="M4 8h14M15 5l3 3-3 3M20 16H6M9 13l-3 3 3 3" /></Icon>
export const GiftIcon = (p) => <Icon {...p}><path d="M4 10h16v10H4zM3 7h18v3H3zM12 7v13" /><path d="M12 7H8.5A2.5 2.5 0 1 1 11 4.5ZM12 7h3.5A2.5 2.5 0 1 0 13 4.5Z" /></Icon>
export const SlidersIcon = (p) => <Icon {...p}><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></Icon>
export const ArrowRightIcon = (p) => <Icon {...p}><path d="M5 12h14M14 7l5 5-5 5" /></Icon>
export const ArrowUpIcon = (p) => <Icon {...p}><path d="M12 20V4M6.5 9.5 12 4l5.5 5.5" /></Icon>
export const ShieldCheckIcon = (p) => <Icon {...p}><path d="M12 3 5 6v5c0 4.4 2.8 8 7 10 4.2-2 7-5.6 7-10V6Z" /><path d="m8.8 12 2.1 2.1 4.5-4.5" /></Icon>
export const MapPinIcon = (p) => <Icon {...p}><path d="M12 21s6-5.5 6-11a6 6 0 1 0-12 0c0 5.5 6 11 6 11Z" /><circle cx="12" cy="10" r="2" /></Icon>
export const PauseIcon = (p) => <Icon {...p}><path d="M8 5v14M16 5v14" strokeWidth="3" /></Icon>
export const PlayIcon = (p) => <Icon {...p}><path d="M6 4l13 8-13 8Z" fill="currentColor" /></Icon>
