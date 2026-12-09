/* Icons of the Condivisioni and invitation screens (decorative: always aria-hidden). */
type IconProps = { size?: number; color?: string; width?: number };

const svg = (size: number, color: string, width: number, children: React.ReactNode) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;

export const BackIcon = () => svg(18, '#fff', 2.6, <path d="M15 5l-7 7 7 7" />);
export const CloseIcon = () => svg(20, '#fff', 2.6, <path d="M6 6l12 12M18 6L6 18" />);
export const ChevronIcon = ({ size = 18, color = 'currentColor', width = 2.8 }: IconProps) => svg(size, color, width, <path d="M9 5l7 7-7 7" />);
export const CheckIcon = ({ size = 16, color = 'currentColor', width = 3 }: IconProps) => svg(size, color, width, <path d="M5 12.5l4.5 4.5L19 7.5" />);
export const PhoneIcon = () => svg(22, '#fff', 2, <><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M10.5 18.5h3" /></>);
export const PeopleIcon = ({ size = 30, color = '#C8F03A', width = 1.9 }: IconProps) => svg(size, color, width, <><circle cx="8.5" cy="8" r="3.2" /><circle cx="16.5" cy="9" r="2.6" /><path d="M2.8 19.5c.6-3.6 3-5.4 5.7-5.4s5.1 1.8 5.7 5.4" /><path d="M15 14.4c2.6-.4 5 1 5.8 4.6" /></>);
export const SyncIcon = ({ size = 20, color = 'currentColor', width = 2.4 }: IconProps) => svg(size, color, width, <><path d="M20 11a8 8 0 0 0-14.3-4.3L4 9" /><path d="M4 4v5h5" /><path d="M4 13a8 8 0 0 0 14.3 4.3L20 15" /><path d="M20 20v-5h-5" /></>);
export const InfoIcon = ({ size = 18, color = '#5C6B85', width = 2 }: IconProps) => svg(size, color, width, <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.8v.2" /></>);
export const LinkIcon = ({ size = 20 }: IconProps) => svg(size, 'currentColor', 2.4, <><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1" /><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" /></>);
export const CopyIcon = () => svg(18, 'currentColor', 2.3, <><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5" /><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></>);
export const MailIcon = () => svg(20, '#17488F', 2, <><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3.5 7l8.5 6 8.5-6" /></>);
export const LockIcon = ({ size = 22, color = '#17488F', width = 2 }: IconProps) => svg(size, color, width, <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>);
export const LeaveIcon = ({ size = 20, color = '#A3262C', width = 2.3 }: IconProps) => svg(size, color, width, <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 16l-4-4 4-4M6 12h10" /></>);
export const ShareIcon = () => svg(20, 'currentColor', 2.4, <><path d="M12 3v12M7.5 7.5L12 3l4.5 4.5" /><path d="M5 12v6.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V12" /></>);
export const ClockIcon = ({ size = 16, color = '#5C6B85', width = 2.2 }: IconProps) => svg(size, color, width, <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>);
export const UserIcon = () => svg(20, 'currentColor', 2.2, <><circle cx="12" cy="9" r="3.6" /><path d="M5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5" /></>);
export const WarningIcon = () => svg(24, 'currentColor', 2.2, <><path d="M12 3.5l9.5 16.5h-19z" /><path d="M12 10v4.5M12 17.2v.2" /></>);
export const MoreIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="#0B2A5B" aria-hidden="true"><circle cx="5.5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="18.5" cy="12" r="1.9" /></svg>;
