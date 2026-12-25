// The front ends draw Lucide's icons; Beetle draws Phosphor's. Here is each name they ask for, in Phosphor.
// A name that is missing stops the build.
import type { ComponentType, SVGProps } from "react";
import {
  AlignBottomSimple as PAlignBottomSimple, AlignCenterVerticalSimple as PAlignCenterVerticalSimple, AlignTopSimple as PAlignTopSimple, ArrowClockwise
  as PArrowClockwise, ArrowCounterClockwise as PArrowCounterClockwise, ArrowElbowDownRight as PArrowElbowDownRight, ArrowLeft as PArrowLeft,
  ArrowRight as PArrowRight, ArrowUDownLeft as PArrowUDownLeft, ArrowUUpLeft as PArrowUUpLeft, ArrowUUpRight as PArrowUUpRight, ArrowUp as PArrowUp,
  ArrowUpRight as PArrowUpRight, ArrowsClockwise as PArrowsClockwise, ArrowsInLineHorizontal as PArrowsInLineHorizontal, ArrowsLeftRight as
  PArrowsLeftRight, Bell as PBell, BookOpen as PBookOpen, Books as PBooks, BracketsCurly as PBracketsCurly, CaretDown as PCaretDown, CaretLeft as
  PCaretLeft, CaretRight as PCaretRight, CaretUp as PCaretUp, ChartBar as PChartBar, ChatCircle as PChatCircle, ChatCircleText as PChatCircleText,
  Check as PCheck, CheckCircle as PCheckCircle, CheckSquare as PCheckSquare, CircleHalf as PCircleHalf, CircleNotch as PCircleNotch, ClipboardText as
  PClipboardText, Clock as PClock, ClockCounterClockwise as PClockCounterClockwise, Code as PCode, CodeBlock as PCodeBlock, Columns as PColumns,
  ColumnsPlusRight as PColumnsPlusRight, Command as PCommand, Compass as PCompass, Copy as PCopy, Crop as PCrop, DoorOpen as PDoorOpen, DotsThree as
  PDotsThree, DownloadSimple as PDownloadSimple, EnvelopeSimple as PEnvelopeSimple, Eraser as PEraser, Eye as PEye, EyeSlash as PEyeSlash, Eyedropper
  as PEyedropper, File as PFile, FileArrowDown as PFileArrowDown, FileArrowUp as PFileArrowUp, FileCode as PFileCode, FileImage as PFileImage,
  FilePlus as PFilePlus, FileText as PFileText, FileVideo as PFileVideo, FileZip as PFileZip, Folder as PFolder, FolderOpen as PFolderOpen, FolderPlus
  as PFolderPlus, FolderSimple as PFolderSimple, Funnel as PFunnel, GitBranch as PGitBranch, GitDiff as PGitDiff, GlobeSimple as PGlobeSimple,
  GridFour as PGridFour, Hash as PHash, Highlighter as PHighlighter, House as PHouse, Image as PImage, Info as PInfo, LinkSimple as PLinkSimple, List
  as PList, ListBullets as PListBullets, ListChecks as PListChecks, ListDashes as PListDashes, ListNumbers as PListNumbers, Lock as PLock, LockSimple
  as PLockSimple, MagnifyingGlass as PMagnifyingGlass, MagnifyingGlassMinus as PMagnifyingGlassMinus, Microphone as PMicrophone, Minus as PMinus,
  Monitor as PMonitor, Moon as PMoon, PaintBucket as PPaintBucket, Palette as PPalette, Pause as PPause, PencilSimple as PPencilSimple,
  PencilSimpleLine as PPencilSimpleLine, Play as PPlay, Plus as PPlus, Quotes as PQuotes, Rows as PRows, RowsPlusBottom as PRowsPlusBottom, Scissors
  as PScissors, SelectionAll as PSelectionAll, ShareNetwork as PShareNetwork, Sigma as PSigma, SignOut as PSignOut, Smiley as PSmiley, Snowflake as
  PSnowflake, SortAscending as PSortAscending, SortDescending as PSortDescending, Square as PSquare, Star as PStar, Storefront as PStorefront, Sun as
  PSun, Table as PTable, Tag as PTag, TerminalWindow as PTerminalWindow, TextAUnderline as PTextAUnderline, TextAlignCenter as PTextAlignCenter,
  TextAlignLeft as PTextAlignLeft, TextAlignRight as PTextAlignRight, TextB as PTextB, TextHOne as PTextHOne, TextHThree as PTextHThree, TextHTwo as
  PTextHTwo, TextItalic as PTextItalic, TextStrikethrough as PTextStrikethrough, TextSuperscript as PTextSuperscript, TextT as PTextT, TextUnderline
  as PTextUnderline, Trash as PTrash, Tray as PTray, TreeStructure as PTreeStructure, UploadSimple as PUploadSimple, User as PUser, UserCircle as
  PUserCircle, UserMinus as PUserMinus, Users as PUsers, Warning as PWarning, WarningCircle as PWarningCircle, X as PX, XCircle as PXCircle,
} from "@phosphor-icons/react";

export type LucideProps = SVGProps<SVGSVGElement> & { size?: number | string; strokeWidth?: number | string; absoluteStrokeWidth?: boolean };
export type LucideIcon = ComponentType<LucideProps>;
/** Lucide's props that Phosphor has no use for are left out: its lines are drawn, not stroked. */
const as = (Icon: ComponentType<Record<string, unknown>>): LucideIcon => function Glyph({ size = 16, strokeWidth: _stroke, absoluteStrokeWidth: _absolute, ...rest }) {
  return <Icon size={size} weight="regular" {...rest} />;
};

export const AlignCenter = /* @__PURE__ */ as(PTextAlignCenter);
export const AlignLeft = /* @__PURE__ */ as(PTextAlignLeft);
export const AlignRight = /* @__PURE__ */ as(PTextAlignRight);
export const AlignVerticalJustifyCenter = /* @__PURE__ */ as(PAlignCenterVerticalSimple);
export const AlignVerticalJustifyEnd = /* @__PURE__ */ as(PAlignBottomSimple);
export const AlignVerticalJustifyStart = /* @__PURE__ */ as(PAlignTopSimple);
export const ArrowDownWideNarrow = /* @__PURE__ */ as(PSortDescending);
export const ArrowLeft = /* @__PURE__ */ as(PArrowLeft);
export const ArrowLeftRight = /* @__PURE__ */ as(PArrowsLeftRight);
export const ArrowRight = /* @__PURE__ */ as(PArrowRight);
export const ArrowUp = /* @__PURE__ */ as(PArrowUp);
export const ArrowUpNarrowWide = /* @__PURE__ */ as(PSortAscending);
export const ArrowUpRight = /* @__PURE__ */ as(PArrowUpRight);
export const Baseline = /* @__PURE__ */ as(PTextAUnderline);
export const Bell = /* @__PURE__ */ as(PBell);
export const BetweenHorizontalStart = /* @__PURE__ */ as(PRowsPlusBottom);
export const BetweenVerticalStart = /* @__PURE__ */ as(PColumnsPlusRight);
export const Bold = /* @__PURE__ */ as(PTextB);
export const BookOpen = /* @__PURE__ */ as(PBookOpen);
export const Braces = /* @__PURE__ */ as(PBracketsCurly);
export const ChartColumn = /* @__PURE__ */ as(PChartBar);
export const Check = /* @__PURE__ */ as(PCheck);
export const CheckSquare = /* @__PURE__ */ as(PListChecks);
export const CheckSquare2 = /* @__PURE__ */ as(PCheckSquare);
export const ChevronDown = /* @__PURE__ */ as(PCaretDown);
export const ChevronLeft = /* @__PURE__ */ as(PCaretLeft);
export const ChevronRight = /* @__PURE__ */ as(PCaretRight);
export const ChevronUp = /* @__PURE__ */ as(PCaretUp);
export const CircleAlert = /* @__PURE__ */ as(PWarningCircle);
export const CircleCheck = /* @__PURE__ */ as(PCheckCircle);
export const CircleUserRound = /* @__PURE__ */ as(PUserCircle);
export const CircleX = /* @__PURE__ */ as(PXCircle);
export const ClipboardPaste = /* @__PURE__ */ as(PClipboardText);
export const Clock = /* @__PURE__ */ as(PClock);
export const Code = /* @__PURE__ */ as(PCode);
export const Code2 = /* @__PURE__ */ as(PCodeBlock);
export const Columns3 = /* @__PURE__ */ as(PColumns);
export const Command = /* @__PURE__ */ as(PCommand);
export const Compass = /* @__PURE__ */ as(PCompass);
export const Copy = /* @__PURE__ */ as(PCopy);
export const CornerDownRight = /* @__PURE__ */ as(PArrowElbowDownRight);
export const Crop = /* @__PURE__ */ as(PCrop);
export const DoorOpen = /* @__PURE__ */ as(PDoorOpen);
export const Download = /* @__PURE__ */ as(PDownloadSimple);
export const Ellipsis = /* @__PURE__ */ as(PDotsThree);
export const Eraser = /* @__PURE__ */ as(PEraser);
export const Eye = /* @__PURE__ */ as(PEye);
export const EyeOff = /* @__PURE__ */ as(PEyeSlash);
export const File = /* @__PURE__ */ as(PFile);
export const FileArchive = /* @__PURE__ */ as(PFileZip);
export const FileCode2 = /* @__PURE__ */ as(PFileCode);
export const FileImage = /* @__PURE__ */ as(PFileImage);
export const FileInput = /* @__PURE__ */ as(PFileArrowDown);
export const FilePlay = /* @__PURE__ */ as(PFileVideo);
export const FilePlus2 = /* @__PURE__ */ as(PFilePlus);
export const FileSpreadsheet = /* @__PURE__ */ as(PTable);
export const FileText = /* @__PURE__ */ as(PFileText);
export const FileUp = /* @__PURE__ */ as(PFileArrowUp);
export const Folder = /* @__PURE__ */ as(PFolder);
export const FolderInput = /* @__PURE__ */ as(PFolderSimple);
export const FolderOpen = /* @__PURE__ */ as(PFolderOpen);
export const FolderPlus = /* @__PURE__ */ as(PFolderPlus);
export const FolderTree = /* @__PURE__ */ as(PTreeStructure);
export const GitBranch = /* @__PURE__ */ as(PGitBranch);
export const GitCompare = /* @__PURE__ */ as(PGitDiff);
export const Globe = /* @__PURE__ */ as(PGlobeSimple);
export const Grid2x2 = /* @__PURE__ */ as(PGridFour);
export const Hash = /* @__PURE__ */ as(PHash);
export const Heading1 = /* @__PURE__ */ as(PTextHOne);
export const Heading2 = /* @__PURE__ */ as(PTextHTwo);
export const Heading3 = /* @__PURE__ */ as(PTextHThree);
export const Highlighter = /* @__PURE__ */ as(PHighlighter);
export const History = /* @__PURE__ */ as(PClockCounterClockwise);
export const Home = /* @__PURE__ */ as(PHouse);
export const Image = /* @__PURE__ */ as(PImage);
export const Inbox = /* @__PURE__ */ as(PTray);
export const Info = /* @__PURE__ */ as(PInfo);
export const Italic = /* @__PURE__ */ as(PTextItalic);
export const Library = /* @__PURE__ */ as(PBooks);
export const Link = /* @__PURE__ */ as(PLinkSimple);
export const Link2 = /* @__PURE__ */ as(PLinkSimple);
export const List = /* @__PURE__ */ as(PListBullets);
export const ListChecks = /* @__PURE__ */ as(PListChecks);
export const ListFilter = /* @__PURE__ */ as(PFunnel);
export const ListOrdered = /* @__PURE__ */ as(PListNumbers);
export const ListTree = /* @__PURE__ */ as(PListDashes);
export const Loader2 = /* @__PURE__ */ as(PCircleNotch);
export const LoaderCircle = /* @__PURE__ */ as(PCircleNotch);
export const Lock = /* @__PURE__ */ as(PLock);
export const LockKeyhole = /* @__PURE__ */ as(PLockSimple);
export const LogOut = /* @__PURE__ */ as(PSignOut);
export const Mail = /* @__PURE__ */ as(PEnvelopeSimple);
export const Menu = /* @__PURE__ */ as(PList);
export const MessageSquare = /* @__PURE__ */ as(PChatCircle);
export const MessageSquarePlus = /* @__PURE__ */ as(PChatCircleText);
export const MessageSquareText = /* @__PURE__ */ as(PChatCircleText);
export const Mic = /* @__PURE__ */ as(PMicrophone);
export const Minus = /* @__PURE__ */ as(PMinus);
export const Monitor = /* @__PURE__ */ as(PMonitor);
export const Moon = /* @__PURE__ */ as(PMoon);
export const MoreHorizontal = /* @__PURE__ */ as(PDotsThree);
export const PaintBucket = /* @__PURE__ */ as(PPaintBucket);
export const Palette = /* @__PURE__ */ as(PPalette);
export const Pause = /* @__PURE__ */ as(PPause);
export const PenLine = /* @__PURE__ */ as(PPencilSimpleLine);
export const Pencil = /* @__PURE__ */ as(PPencilSimple);
export const PencilLine = /* @__PURE__ */ as(PPencilSimpleLine);
export const Pipette = /* @__PURE__ */ as(PEyedropper);
export const Play = /* @__PURE__ */ as(PPlay);
export const Plus = /* @__PURE__ */ as(PPlus);
export const Quote = /* @__PURE__ */ as(PQuotes);
export const Redo2 = /* @__PURE__ */ as(PArrowUUpRight);
export const RefreshCw = /* @__PURE__ */ as(PArrowsClockwise);
export const RotateCcw = /* @__PURE__ */ as(PArrowCounterClockwise);
export const RotateCw = /* @__PURE__ */ as(PArrowClockwise);
export const Rows3 = /* @__PURE__ */ as(PRows);
export const Scissors = /* @__PURE__ */ as(PScissors);
export const Search = /* @__PURE__ */ as(PMagnifyingGlass);
export const SearchX = /* @__PURE__ */ as(PMagnifyingGlassMinus);
export const Share2 = /* @__PURE__ */ as(PShareNetwork);
export const Sheet = /* @__PURE__ */ as(PTable);
export const Sigma = /* @__PURE__ */ as(PSigma);
export const SmilePlus = /* @__PURE__ */ as(PSmiley);
export const Snowflake = /* @__PURE__ */ as(PSnowflake);
export const Square = /* @__PURE__ */ as(PSquare);
export const SquareCheck = /* @__PURE__ */ as(PCheckSquare);
export const Star = /* @__PURE__ */ as(PStar);
export const Store = /* @__PURE__ */ as(PStorefront);
export const Strikethrough = /* @__PURE__ */ as(PTextStrikethrough);
export const Sun = /* @__PURE__ */ as(PSun);
export const SunMoon = /* @__PURE__ */ as(PCircleHalf);
export const Superscript = /* @__PURE__ */ as(PTextSuperscript);
export const Table = /* @__PURE__ */ as(PTable);
export const TableCellsMerge = /* @__PURE__ */ as(PArrowsInLineHorizontal);
export const Tag = /* @__PURE__ */ as(PTag);
export const TerminalSquare = /* @__PURE__ */ as(PTerminalWindow);
export const Text = /* @__PURE__ */ as(PTextAlignLeft);
export const TextSelect = /* @__PURE__ */ as(PSelectionAll);
export const Trash2 = /* @__PURE__ */ as(PTrash);
export const TriangleAlert = /* @__PURE__ */ as(PWarning);
export const Type = /* @__PURE__ */ as(PTextT);
export const Underline = /* @__PURE__ */ as(PTextUnderline);
export const Undo2 = /* @__PURE__ */ as(PArrowUUpLeft);
export const Upload = /* @__PURE__ */ as(PUploadSimple);
export const UserMinus = /* @__PURE__ */ as(PUserMinus);
export const UserRound = /* @__PURE__ */ as(PUser);
export const Users = /* @__PURE__ */ as(PUsers);
export const WrapText = /* @__PURE__ */ as(PArrowUDownLeft);
export const X = /* @__PURE__ */ as(PX);
