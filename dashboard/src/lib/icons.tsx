import type { Icon as PhosphorIcon, IconProps } from '@phosphor-icons/react';
import {
  AddressBookIcon as PhAddressBook,
  AlignBottomIcon as PhAlignBottom,
  AlignCenterHorizontalIcon as PhAlignCenterHorizontal,
  AlignCenterVerticalIcon as PhAlignCenterVertical,
  AlignLeftIcon as PhAlignLeft,
  AlignRightIcon as PhAlignRight,
  AlignTopIcon as PhAlignTop,
  ArrowClockwiseIcon as PhArrowClockwise,
  ArrowCounterClockwiseIcon as PhArrowCounterClockwise,
  ArrowLeftIcon as PhArrowLeft,
  ArrowLineDownIcon as PhArrowLineDown,
  ArrowLineUpIcon as PhArrowLineUp,
  ArrowRightIcon as PhArrowRight,
  ArrowsClockwiseIcon as PhArrowsClockwise,
  ArrowsHorizontalIcon as PhArrowsHorizontal,
  ArrowsOutIcon as PhArrowsOut,
  ArrowsVerticalIcon as PhArrowsVertical,
  BatteryFullIcon as PhBatteryFull,
  BellIcon as PhBell,
  BookOpenIcon as PhBookOpen,
  BriefcaseIcon as PhBriefcase,
  BuildingsIcon as PhBuildings,
  CalculatorIcon as PhCalculator,
  CalendarDotsIcon as PhCalendarDots,
  CameraIcon as PhCamera,
  CaretDownIcon as PhCaretDown,
  CaretLeftIcon as PhCaretLeft,
  CaretRightIcon as PhCaretRight,
  CaretUpIcon as PhCaretUp,
  CellSignalFullIcon as PhCellSignalFull,
  ChartBarIcon as PhChartBar,
  ChartLineIcon as PhChartLine,
  ChartPieIcon as PhChartPie,
  ChatCenteredTextIcon as PhChatCenteredText,
  ChatCircleDotsIcon as PhChatCircleDots,
  ChatSlashIcon as PhChatSlash,
  ChatTeardropTextIcon as PhChatTeardropText,
  ChatTextIcon as PhChatText,
  CheckIcon as PhCheck,
  CheckCircleIcon as PhCheckCircle,
  CircleIcon as PhCircle,
  ClipboardIcon as PhClipboard,
  ClockIcon as PhClock,
  CompassIcon as PhCompass,
  CopyIcon as PhCopy,
  CornersOutIcon as PhCornersOut,
  CreditCardIcon as PhCreditCard,
  CrownIcon as PhCrown,
  CurrencyEurIcon as PhCurrencyEur,
  CursorIcon as PhCursor,
  DoorOpenIcon as PhDoorOpen,
  DotsSixVerticalIcon as PhDotsSixVertical,
  DotsThreeIcon as PhDotsThree,
  DownloadSimpleIcon as PhDownloadSimple,
  DropIcon as PhDrop,
  EnvelopeIcon as PhEnvelope,
  EnvelopeOpenIcon as PhEnvelopeOpen,
  EnvelopeSimpleIcon as PhEnvelopeSimple,
  EyeIcon as PhEye,
  EyeSlashIcon as PhEyeSlash,
  EyedropperIcon as PhEyedropper,
  FileArrowUpIcon as PhFileArrowUp,
  FileTextIcon as PhFileText,
  FileXlsIcon as PhFileXls,
  GearIcon as PhGear,
  ImageBrokenIcon as PhImageBroken,
  ImageSquareIcon as PhImageSquare,
  InfoIcon as PhInfo,
  KeyIcon as PhKey,
  LeafIcon as PhLeaf,
  LifebuoyIcon as PhLifebuoy,
  LightningIcon as PhLightning,
  LinkIcon as PhLink,
  ListIcon as PhList,
  ListChecksIcon as PhListChecks,
  LockIcon as PhLock,
  LockOpenIcon as PhLockOpen,
  MagicWandIcon as PhMagicWand,
  MagnifyingGlassIcon as PhMagnifyingGlass,
  MagnifyingGlassMinusIcon as PhMagnifyingGlassMinus,
  MagnifyingGlassPlusIcon as PhMagnifyingGlassPlus,
  MapPinIcon as PhMapPin,
  MinusIcon as PhMinus,
  NotePencilIcon as PhNotePencil,
  PackageIcon as PhPackage,
  PaintBrushIcon as PhPaintBrush,
  PaintRollerIcon as PhPaintRoller,
  PaperPlaneTiltIcon as PhPaperPlaneTilt,
  PaperclipIcon as PhPaperclip,
  PauseIcon as PhPause,
  PencilSimpleIcon as PhPencilSimple,
  PlayIcon as PhPlay,
  PlusIcon as PhPlus,
  QuestionIcon as PhQuestion,
  ReceiptIcon as PhReceipt,
  RepeatIcon as PhRepeat,
  RobotIcon as PhRobot,
  ScrollIcon as PhScroll,
  ShapesIcon as PhShapes,
  ShareNetworkIcon as PhShareNetwork,
  ShieldCheckIcon as PhShieldCheck,
  SidebarSimpleIcon as PhSidebarSimple,
  SignOutIcon as PhSignOut,
  SlidersHorizontalIcon as PhSlidersHorizontal,
  SparkleIcon as PhSparkle,
  SpinnerGapIcon as PhSpinnerGap,
  SquareIcon as PhSquare,
  SquaresFourIcon as PhSquaresFour,
  StackIcon as PhStack,
  SwatchesIcon as PhSwatches,
  TableIcon as PhTable,
  TargetIcon as PhTarget,
  TextAaIcon as PhTextAa,
  TextAlignCenterIcon as PhTextAlignCenter,
  TextAlignLeftIcon as PhTextAlignLeft,
  TextAlignRightIcon as PhTextAlignRight,
  TextBIcon as PhTextB,
  TextItalicIcon as PhTextItalic,
  TextTIcon as PhTextT,
  TextUnderlineIcon as PhTextUnderline,
  TrashIcon as PhTrash,
  TrayIcon as PhTray,
  TrendUpIcon as PhTrendUp,
  TriangleIcon as PhTriangle,
  UploadSimpleIcon as PhUploadSimple,
  UserIcon as PhUser,
  UserCircleIcon as PhUserCircle,
  UserPlusIcon as PhUserPlus,
  UsersIcon as PhUsers,
  UsersThreeIcon as PhUsersThree,
  WalletIcon as PhWallet,
  WarningIcon as PhWarning,
  WarningCircleIcon as PhWarningCircle,
  WifiHighIcon as PhWifiHigh,
  WifiSlashIcon as PhWifiSlash,
  WrenchIcon as PhWrench,
  XIcon as PhX,
  XCircleIcon as PhXCircle,
} from '@phosphor-icons/react';
import type { JSX } from 'react';

/*
 * Icônes de l'app : Phosphor, graisse Light partout (contour fin, homogène).
 * Les noms exportés restent ceux utilisés dans le code ; pour changer
 * d'icône ou de graisse, modifier uniquement ce fichier.
 */
export type { IconProps };
export type IconComponent = (props: IconProps & { strokeWidth?: number | string }) => JSX.Element;

function make(Ph: PhosphorIcon, name: string): IconComponent {
  // strokeWidth (hérité de Lucide) est ignoré : la graisse est fixée à Light.
  const Icon = ({ strokeWidth: _sw, ...props }: IconProps & { strokeWidth?: number | string }) => (
    <Ph weight="light" {...props} />
  );
  Icon.displayName = name;
  return Icon;
}

export const AlertTriangle = make(PhWarning, 'AlertTriangle');
export const AlignCenter = make(PhTextAlignCenter, 'AlignCenter');
export const AlignCenterHorizontal = make(PhAlignCenterHorizontal, 'AlignCenterHorizontal');
export const AlignCenterVertical = make(PhAlignCenterVertical, 'AlignCenterVertical');
export const AlignEndHorizontal = make(PhAlignRight, 'AlignEndHorizontal');
export const AlignEndVertical = make(PhAlignBottom, 'AlignEndVertical');
export const AlignHorizontalSpaceAround = make(PhArrowsHorizontal, 'AlignHorizontalSpaceAround');
export const AlignLeft = make(PhTextAlignLeft, 'AlignLeft');
export const AlignRight = make(PhTextAlignRight, 'AlignRight');
export const AlignStartHorizontal = make(PhAlignLeft, 'AlignStartHorizontal');
export const AlignStartVertical = make(PhAlignTop, 'AlignStartVertical');
export const AlignVerticalSpaceAround = make(PhArrowsVertical, 'AlignVerticalSpaceAround');
export const ArrowDownToLine = make(PhArrowLineDown, 'ArrowDownToLine');
export const ArrowLeft = make(PhArrowLeft, 'ArrowLeft');
export const ArrowRight = make(PhArrowRight, 'ArrowRight');
export const ArrowUpToLine = make(PhArrowLineUp, 'ArrowUpToLine');
export const BatteryFull = make(PhBatteryFull, 'BatteryFull');
export const Bell = make(PhBell, 'Bell');
export const Bold = make(PhTextB, 'Bold');
export const BookOpen = make(PhBookOpen, 'BookOpen');
export const Bot = make(PhRobot, 'Bot');
export const BriefcaseBusiness = make(PhBriefcase, 'BriefcaseBusiness');
export const Building2 = make(PhBuildings, 'Building2');
export const Calculator = make(PhCalculator, 'Calculator');
export const CalendarDays = make(PhCalendarDots, 'CalendarDays');
export const Camera = make(PhCamera, 'Camera');
export const CaseUpper = make(PhTextAa, 'CaseUpper');
export const ChartColumn = make(PhChartBar, 'ChartColumn');
export const ChartLine = make(PhChartLine, 'ChartLine');
export const ChartPie = make(PhChartPie, 'ChartPie');
export const Check = make(PhCheck, 'Check');
export const CheckCircle2 = make(PhCheckCircle, 'CheckCircle2');
export const ChevronDown = make(PhCaretDown, 'ChevronDown');
export const ChevronLeft = make(PhCaretLeft, 'ChevronLeft');
export const ChevronRight = make(PhCaretRight, 'ChevronRight');
export const ChevronUp = make(PhCaretUp, 'ChevronUp');
export const Circle = make(PhCircle, 'Circle');
export const CircleAlert = make(PhWarningCircle, 'CircleAlert');
export const CircleCheck = make(PhCheckCircle, 'CircleCheck');
export const CircleHelp = make(PhQuestion, 'CircleHelp');
export const ClipboardPaste = make(PhClipboard, 'ClipboardPaste');
export const Clock = make(PhClock, 'Clock');
export const Compass = make(PhCompass, 'Compass');
export const ContactRound = make(PhAddressBook, 'ContactRound');
export const Copy = make(PhCopy, 'Copy');
export const CreditCard = make(PhCreditCard, 'CreditCard');
export const Crown = make(PhCrown, 'Crown');
export const DoorOpen = make(PhDoorOpen, 'DoorOpen');
export const Download = make(PhDownloadSimple, 'Download');
export const Droplets = make(PhDrop, 'Droplets');
export const Euro = make(PhCurrencyEur, 'Euro');
export const Eye = make(PhEye, 'Eye');
export const EyeOff = make(PhEyeSlash, 'EyeOff');
export const FileCheck2 = make(PhFileText, 'FileCheck2');
export const FilePenLine = make(PhNotePencil, 'FilePenLine');
export const FileSpreadsheet = make(PhFileXls, 'FileSpreadsheet');
export const FileText = make(PhFileText, 'FileText');
export const FileUp = make(PhFileArrowUp, 'FileUp');
export const GripVertical = make(PhDotsSixVertical, 'GripVertical');
export const HelpCircle = make(PhQuestion, 'HelpCircle');
export const ImageOff = make(PhImageBroken, 'ImageOff');
export const ImagePlus = make(PhImageSquare, 'ImagePlus');
export const Inbox = make(PhTray, 'Inbox');
export const Info = make(PhInfo, 'Info');
export const Italic = make(PhTextItalic, 'Italic');
export const KeyRound = make(PhKey, 'KeyRound');
export const Layers = make(PhStack, 'Layers');
export const LayoutDashboard = make(PhSquaresFour, 'LayoutDashboard');
export const Leaf = make(PhLeaf, 'Leaf');
export const LifeBuoy = make(PhLifebuoy, 'LifeBuoy');
export const Link2 = make(PhLink, 'Link2');
export const ListChecks = make(PhListChecks, 'ListChecks');
export const Loader2 = make(PhSpinnerGap, 'Loader2');
export const Lock = make(PhLock, 'Lock');
export const LogOut = make(PhSignOut, 'LogOut');
export const Mail = make(PhEnvelope, 'Mail');
export const MailCheck = make(PhEnvelopeOpen, 'MailCheck');
export const MailWarning = make(PhEnvelopeSimple, 'MailWarning');
export const MapPin = make(PhMapPin, 'MapPin');
export const Maximize = make(PhCornersOut, 'Maximize');
export const Maximize2 = make(PhArrowsOut, 'Maximize2');
export const Menu = make(PhList, 'Menu');
export const MessageCircleQuestion = make(PhChatCircleDots, 'MessageCircleQuestion');
export const MessageSquare = make(PhChatCenteredText, 'MessageSquare');
export const MessageSquareOff = make(PhChatSlash, 'MessageSquareOff');
export const MessageSquarePlus = make(PhChatTeardropText, 'MessageSquarePlus');
export const MessageSquareText = make(PhChatText, 'MessageSquareText');
export const Minus = make(PhMinus, 'Minus');
export const MoreHorizontal = make(PhDotsThree, 'MoreHorizontal');
export const MousePointer2 = make(PhCursor, 'MousePointer2');
export const Package = make(PhPackage, 'Package');
export const PaintRoller = make(PhPaintRoller, 'PaintRoller');
export const Paintbrush = make(PhPaintBrush, 'Paintbrush');
export const PanelLeftClose = make(PhSidebarSimple, 'PanelLeftClose');
export const PanelLeftOpen = make(PhSidebarSimple, 'PanelLeftOpen');
export const Paperclip = make(PhPaperclip, 'Paperclip');
export const Pause = make(PhPause, 'Pause');
export const Pencil = make(PhPencilSimple, 'Pencil');
export const Pipette = make(PhEyedropper, 'Pipette');
export const Play = make(PhPlay, 'Play');
export const Plus = make(PhPlus, 'Plus');
export const Receipt = make(PhReceipt, 'Receipt');
export const Redo2 = make(PhArrowClockwise, 'Redo2');
export const RefreshCw = make(PhArrowsClockwise, 'RefreshCw');
export const Repeat = make(PhRepeat, 'Repeat');
export const RotateCcw = make(PhArrowCounterClockwise, 'RotateCcw');
export const ScrollText = make(PhScroll, 'ScrollText');
export const Search = make(PhMagnifyingGlass, 'Search');
export const Send = make(PhPaperPlaneTilt, 'Send');
export const Settings = make(PhGear, 'Settings');
export const Shapes = make(PhShapes, 'Shapes');
export const Share2 = make(PhShareNetwork, 'Share2');
export const ShieldCheck = make(PhShieldCheck, 'ShieldCheck');
export const Signal = make(PhCellSignalFull, 'Signal');
export const SlidersHorizontal = make(PhSlidersHorizontal, 'SlidersHorizontal');
export const Sparkles = make(PhSparkle, 'Sparkles');
export const Square = make(PhSquare, 'Square');
export const SwatchBook = make(PhSwatches, 'SwatchBook');
export const Table2 = make(PhTable, 'Table2');
export const Target = make(PhTarget, 'Target');
export const Trash2 = make(PhTrash, 'Trash2');
export const TrendingUp = make(PhTrendUp, 'TrendingUp');
export const Triangle = make(PhTriangle, 'Triangle');
export const Type = make(PhTextT, 'Type');
export const Underline = make(PhTextUnderline, 'Underline');
export const Undo2 = make(PhArrowCounterClockwise, 'Undo2');
export const Unlock = make(PhLockOpen, 'Unlock');
export const Upload = make(PhUploadSimple, 'Upload');
export const User = make(PhUser, 'User');
export const UserPlus = make(PhUserPlus, 'UserPlus');
export const UserRound = make(PhUserCircle, 'UserRound');
export const Users = make(PhUsers, 'Users');
export const UsersRound = make(PhUsersThree, 'UsersRound');
export const Wallet = make(PhWallet, 'Wallet');
export const Wand2 = make(PhMagicWand, 'Wand2');
export const Wifi = make(PhWifiHigh, 'Wifi');
export const WifiOff = make(PhWifiSlash, 'WifiOff');
export const Wrench = make(PhWrench, 'Wrench');
export const X = make(PhX, 'X');
export const XCircle = make(PhXCircle, 'XCircle');
export const Zap = make(PhLightning, 'Zap');
export const ZoomIn = make(PhMagnifyingGlassPlus, 'ZoomIn');
export const ZoomOut = make(PhMagnifyingGlassMinus, 'ZoomOut');
