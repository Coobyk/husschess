import type { SVGProps } from "react";
import {
    ArrowRightIcon,
    BarChartIcon,
    BookOpenIcon,
    BrandGithubIcon,
    CheckIcon,
    ChevronFirstIcon,
    ChevronLastIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    ClipboardIcon,
    CpuIcon,
    DownloadIcon,
    ExternalLinkIcon,
    EyeIcon,
    FlipVerticalIcon,
    Link2Icon,
    ListOrderedIcon,
    Loader2Icon,
    PauseIcon,
    PlayIcon,
    PowerIcon,
    RefreshIcon,
    SettingsIcon,
    SlidersIcon,
    SparklesIcon,
    TargetIcon,
    UserIcon,
    VolumeIcon,
    XIcon
} from "../icons";

export interface IconProps extends SVGProps<SVGSVGElement> {
    /** Square size in px; sets width and height. */
    size?: number | string;
}

type IconComponent = (props: SVGProps<SVGSVGElement>) => JSX.Element;

/**
 * LunIcons components are plain SVGs that take width/height. This adapter keeps
 * the `size` shorthand the app already uses so call sites stay readable.
 */
function withSize(Component: IconComponent) {
    return function Icon({ size = 24, ...rest }: IconProps) {
        return <Component width={size} height={size} {...rest} />;
    };
}

export const ArrowRight = withSize(ArrowRightIcon);
export const BarChart3 = withSize(BarChartIcon);
export const BookOpen = withSize(BookOpenIcon);
export const Check = withSize(CheckIcon);
export const ChevronFirst = withSize(ChevronFirstIcon);
export const ChevronLast = withSize(ChevronLastIcon);
export const ChevronLeft = withSize(ChevronLeftIcon);
export const ChevronRight = withSize(ChevronRightIcon);
export const Clipboard = withSize(ClipboardIcon);
export const Cpu = withSize(CpuIcon);
export const Download = withSize(DownloadIcon);
export const ExternalLink = withSize(ExternalLinkIcon);
export const Eye = withSize(EyeIcon);
export const FlipVertical2 = withSize(FlipVerticalIcon);
export const Github = withSize(BrandGithubIcon);
export const Link2 = withSize(Link2Icon);
export const ListOrdered = withSize(ListOrderedIcon);
export const Loader2 = withSize(Loader2Icon);
export const Pause = withSize(PauseIcon);
export const Play = withSize(PlayIcon);
export const Power = withSize(PowerIcon);
export const RefreshCw = withSize(RefreshIcon);
export const Settings = withSize(SettingsIcon);
export const SlidersHorizontal = withSize(SlidersIcon);
export const Sparkles = withSize(SparklesIcon);
export const Target = withSize(TargetIcon);
export const User = withSize(UserIcon);
export const Volume2 = withSize(VolumeIcon);
export const X = withSize(XIcon);
