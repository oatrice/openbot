import type { MenuAction, MenuComponentProps, MenuComponentRef } from "@expo/ui/community/menu";
import { Menu, type MenuTriggerRef, Separator, SubMenu, Typography } from "heroui-native";
import {
  Fragment,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { BackHandler, Pressable, StyleSheet, useWindowDimensions, View, type ViewInstance } from "react-native";
import { ScrollView } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";
import { createPlacementStore, type MenuRoom, type MenuRoomInputs } from "@/shared/components/menu-placement";
import { visibleActions } from "@/shared/components/menu-visible-actions";
import { createPremountState } from "@/shared/components/premount-state";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpToLine,
  AtSign,
  Bell,
  BellOff,
  Calendar,
  ChartColumn,
  Check,
  Circle,
  CircleCheck,
  CirclePlus,
  CircleStop,
  ClipboardPaste,
  Code,
  Copy,
  CopyPlus,
  Cpu,
  Crosshair,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  File,
  FileText,
  Folder,
  FolderPlus,
  Gauge,
  GitBranch,
  Globe,
  Hash,
  Image,
  Images,
  Inbox,
  Info,
  LayoutGrid,
  Link,
  List,
  ListChecks,
  LogOut,
  MailBadge,
  MailOpen,
  MessageCircleQuestionMark,
  MessagesSquare,
  Minimize2,
  Monitor,
  MousePointerClick,
  type OpenBotIcon,
  Palette,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  ReplyAll,
  RotateCw,
  ScanText,
  Settings,
  Share,
  Signature,
  Smile,
  Sparkles,
  Star,
  StarOff,
  Sun,
  SwitchCamera,
  Tag,
  TextWrap,
  Trash2,
  TriangleAlert,
  Undo2,
  Users,
  X,
  Zap,
  ZapOff,
} from "@/shared/ui/icons";

export type { MenuAction, MenuComponentRef } from "@expo/ui/community/menu";

const ICONS: Partial<Record<string, OpenBotIcon>> = {
  archivebox: Archive,
  "arrow.clockwise": RotateCw,
  bolt: Zap,
  "bolt.slash": ZapOff,
  "camera.rotate": SwitchCamera,
  "doc.viewfinder": ScanText,
  "sun.max": Sun,
  "arrow.down": ArrowDown,
  "arrow.triangle.branch": GitBranch,
  "arrow.up": ArrowUp,
  "arrow.up.arrow.down": ArrowUpDown,
  "arrow.up.to.line": ArrowUpToLine,
  bell: Bell,
  "bell.slash": BellOff,
  "bubble.left.and.bubble.right": MessagesSquare,
  calendar: Calendar,
  cpu: Cpu,
  "chart.bar": ChartColumn,
  "chart.bar.xaxis": ChartColumn,
  "display.2": Monitor,
  speedometer: Gauge,
  "arrow.down.right.and.arrow.up.left": Minimize2,
  checkmark: Check,
  "checkmark.circle": CircleCheck,
  "circle.fill": Circle,
  "circlebadge.fill": Circle,
  checklist: ListChecks,
  "chevron.left.forwardslash.chevron.right": Code,
  "cursorarrow.motionlines": MousePointerClick,
  doc: File,
  "doc.on.clipboard": ClipboardPaste,
  "doc.on.doc": Copy,
  "doc.text": FileText,
  ellipsis: Ellipsis,
  "exclamationmark.triangle": TriangleAlert,
  "envelope.badge": MailBadge,
  "envelope.open": MailOpen,
  eye: Eye,
  "eye.slash": EyeOff,
  folder: Folder,
  "folder.badge.plus": FolderPlus,
  globe: Globe,
  gearshape: Settings,
  "info.circle": Info,
  link: Link,
  "list.bullet": List,
  number: Hash,
  "person.2": Users,
  photo: Image,
  "photo.on.rectangle": Images,
  pin: Pin,
  "pin.slash": PinOff,
  pencil: Pencil,
  pause: Pause,
  play: Play,
  plus: Plus,
  "plus.circle": CirclePlus,
  "plus.square.on.square": CopyPlus,
  "questionmark.bubble": MessageCircleQuestionMark,
  "rectangle.portrait.and.arrow.right": LogOut,
  "square.and.arrow.down": Download,
  "square.and.arrow.up": Share,
  "square.and.arrow.up.on.square": Share,
  scope: Crosshair,
  "square.grid.2x2": LayoutGrid,
  sparkles: Sparkles,
  star: Star,
  "star.slash": StarOff,
  "stop.circle": CircleStop,
  "text.word.spacing": TextWrap,
  trash: Trash2,
  xmark: X,
  tray: Inbox,
  tag: Tag,
  "face.smiling": Smile,
  paintpalette: Palette,
  signature: Signature,
  at: AtSign,
  "arrowshape.turn.up.left.2": ReplyAll,
  "arrow.uturn.backward": Undo2,
};

type MenuColors = { text: string; muted: string; danger: string; separator: string; pressed: string };

type ItemProps = {
  action: MenuAction;
  colors: MenuColors;
  onPressAction: MenuComponentProps["onPressAction"];
};

function actionId(action: MenuAction): string {
  return action.id ?? action.title;
}

function visible(actions: MenuAction[]): MenuAction[] {
  return actions.filter((action) => !action.attributes?.hidden);
}

function groups(actions: MenuAction[]): MenuAction[][] {
  const result: MenuAction[][] = [];
  let loose: MenuAction[] = [];
  for (const action of visible(actions)) {
    if (!action.displayInline || !action.subactions) {
      loose.push(action);
      continue;
    }
    if (loose.length) result.push(loose);
    loose = [];
    result.push(visible(action.subactions));
  }
  if (loose.length) result.push(loose);
  return result.filter((group) => group.length > 0);
}

function MenuItem({ action, colors, onPressAction }: ItemProps) {
  const { subactions, state, attributes, title, titleColor, image, imageColor } = action;
  const color = attributes?.destructive ? colors.danger : colors.text;
  const Icon = typeof image === "string" ? ICONS[image] : undefined;
  const iconColor = imageColor ? String(imageColor) : color;
  const fill = typeof image === "string" && image.endsWith(".fill") ? iconColor : "none";
  const icon = Icon ? <Icon size={18} color={iconColor} fill={fill} /> : null;
  if (subactions?.length) {
    return (
      <SubMenu isDisabled={attributes?.disabled}>
        <SubMenu.Trigger textValue={title}>
          {icon}
          <Typography.Paragraph className="flex-1" weight="normal" numberOfLines={1} style={{ color }}>
            {title}
          </Typography.Paragraph>
          <SubMenu.TriggerIndicator iconProps={{ color: colors.muted }} />
        </SubMenu.Trigger>
        <SubMenu.Content>
          {visible(subactions).map((sub) => (
            <MenuItem key={actionId(sub)} action={sub} colors={colors} onPressAction={onPressAction} />
          ))}
        </SubMenu.Content>
      </SubMenu>
    );
  }
  return (
    <Menu.Item
      variant={attributes?.destructive ? "danger" : "default"}
      isDisabled={attributes?.disabled}
      isSelected={state === "on"}
      animation={{ backgroundColor: { value: colors.pressed } }}
      onPress={() => onPressAction?.({ nativeEvent: { event: actionId(action) } })}
    >
      {icon}
      <Menu.ItemTitle style={{ color: titleColor ?? color }}>{title}</Menu.ItemTitle>
      {state ? <Menu.ItemIndicator iconProps={{ color: colors.text }} /> : null}
    </Menu.Item>
  );
}

export function MenuView({
  ref,
  title,
  actions,
  onPressAction,
  onOpenMenu,
  onCloseMenu,
  shouldOpenOnLongPress,
  style,
  children,
  testID,
  onOpenMeasured,
  premount = false,
}: MenuComponentProps & {
  ref?: Ref<MenuComponentRef>;
  onOpenMeasured?: ((sample: { durationMs: number; first: boolean }) => void) | undefined;
  premount?: boolean | undefined;
}) {
  const anchor = useRef<ViewInstance>(null);
  const menu = useRef<MenuComponentRef>(null);
  const [mounted, setMounted] = useState(premount);
  useEffect(() => {
    if (premount) setMounted(true);
  }, [premount]);
  const pendingOpen = useRef(false);
  const pressedAt = useRef<number | null>(null);
  const hasOpened = useRef(false);
  const open = useCallback(() => {
    if (onOpenMeasured) pressedAt.current = performance.now();
    if (menu.current) {
      menu.current.show();
      return;
    }
    pendingOpen.current = true;
    setMounted(true);
  }, [onOpenMeasured]);
  const reportOpened = useCallback(() => {
    const started = pressedAt.current;
    if (started === null || !onOpenMeasured) return;
    pressedAt.current = null;
    const first = !hasOpened.current;
    hasOpened.current = true;
    onOpenMeasured({ durationMs: performance.now() - started, first });
  }, [onOpenMeasured]);
  useImperativeHandle(ref, () => ({ show: open }), [open]);
  const takePendingOpen = useCallback(() => {
    const pending = pendingOpen.current;
    pendingOpen.current = false;
    return pending;
  }, []);

  return (
    <View style={style} testID={testID}>
      <Pressable
        ref={anchor}
        onPress={shouldOpenOnLongPress ? undefined : open}
        onLongPress={shouldOpenOnLongPress ? open : undefined}
        android_disableSound
        focusable={false}
        accessible={false}
      >
        {children}
        {mounted ? (
          <OpenedMenu
            ref={menu}
            anchor={anchor}
            title={title}
            actions={actions}
            onPressAction={onPressAction}
            onOpenMenu={onOpenMenu}
            onCloseMenu={onCloseMenu}
            onOpened={onOpenMeasured ? reportOpened : undefined}
            premount={premount}
            takePendingOpen={takePendingOpen}
          />
        ) : null}
      </Pressable>
    </View>
  );
}

type OpenedMenuProps = Pick<
  MenuComponentProps,
  "title" | "actions" | "onPressAction" | "onOpenMenu" | "onCloseMenu"
> & {
  ref: Ref<MenuComponentRef>;
  anchor: RefObject<ViewInstance | null>;
  onOpened?: (() => void) | undefined;
  premount?: boolean | undefined;
  takePendingOpen: () => boolean;
};

function OpenedMenu({
  ref,
  anchor,
  title,
  actions,
  onPressAction,
  onOpenMenu,
  onCloseMenu,
  onOpened,
  premount = false,
  takePendingOpen,
}: OpenedMenuProps) {
  const tokens = useCSSVariable([
    "--openbot-text-primary",
    "--openbot-text-muted",
    "--openbot-danger-text",
    "--openbot-text-dim",
    "--openbot-bg-control-active",
  ]);
  const colors: MenuColors = {
    text: String(tokens[0]),
    muted: String(tokens[1]),
    danger: String(tokens[2]),
    separator: String(tokens[3]),
    pressed: String(tokens[4]),
  };
  const { height } = useWindowDimensions();
  const safeArea = useSafeAreaInsets();
  const trigger = useRef<MenuTriggerRef>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [room, setRoom] = useState<MenuRoom | null>(null);
  const placement = useRef(createPlacementStore()).current;
  const premountState = useRef(createPremountState<MenuAction[]>()).current;
  const placementInputs = useRef<MenuRoomInputs | null>(null);
  const openRef = useRef(false);

  const onOpenChange = useCallback(
    (next: boolean) => {
      if (openRef.current === next) return;
      openRef.current = next;
      setIsOpen(next);
      if (next) {
        onOpened?.();
        onOpenMenu?.();
      } else {
        if (premount) {
          premountState.close();
          premountState.settled();
        }
        onCloseMenu?.();
      }
    },
    [onOpenMenu, onCloseMenu, onOpened, premount, premountState],
  );

  const measurePlacement = useCallback(
    (then?: () => void) => {
      const view = anchor.current;
      if (!view) return;
      view.measureInWindow((_x, y, _width, buttonHeight) => {
        const inputs: MenuRoomInputs = {
          windowHeight: height,
          safeAreaTop: safeArea.top,
          safeAreaBottom: safeArea.bottom,
          anchorY: y,
          anchorHeight: buttonHeight,
        };
        placementInputs.current = inputs;
        setRoom(placement.measure(inputs));
        then?.();
      });
    },
    [anchor, height, safeArea.top, safeArea.bottom, placement],
  );

  useEffect(() => {
    if (premount) {
      premountState.premount();
      measurePlacement();
    }
  }, [measurePlacement, premount, premountState]);

  const open = useCallback(() => {
    if (premount) {
      if (!premountState.show()) return;
      premountState.open(actions);
    }
    if (!anchor.current) {
      trigger.current?.open();
      return;
    }
    if (!premount) {
      const view = anchor.current;
      view.measureInWindow((_x, y, _width, buttonHeight) => {
        const above = y - safeArea.top - 12;
        const below = height - y - buttonHeight - safeArea.bottom - 12;
        setRoom(above > below ? { placement: "top", maxHeight: above } : { placement: "bottom", maxHeight: below });
        trigger.current?.open();
      });
      return;
    }
    const inputs = placementInputs.current;
    if (!inputs) {
      // No measurement yet: measure first so the menu never opens at a fallback
      // placement and then jumps once the real room arrives.
      measurePlacement(() => trigger.current?.open());
      return;
    }
    setRoom(placement.resolve(inputs));
    trigger.current?.open();
  }, [actions, anchor, height, measurePlacement, placement, premount, premountState, safeArea.bottom, safeArea.top]);
  useImperativeHandle(ref, () => ({ show: open }), [open]);

  useEffect(() => {
    if (!isOpen) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onOpenChange(false);
      return true;
    });
    return () => subscription.remove();
  }, [isOpen, onOpenChange]);

  const rows = premount ? visibleActions(premountState.state(), premountState.snapshot(), actions) : actions;
  const menuGroups = groups(rows);
  const items = menuGroups.map((group, index) => (
    <Fragment key={group.map(actionId).join("|")}>
      {index > 0 ? (
        <Separator className="mx-3 my-2" thickness={1} style={{ backgroundColor: colors.separator, opacity: 0.5 }} />
      ) : null}
      {group.map((action) => (
        <MenuItem key={actionId(action)} action={action} colors={colors} onPressAction={onPressAction} />
      ))}
    </Fragment>
  ));
  const scrolls = !menuGroups.flat().some((action) => action.subactions?.length);

  return (
    <Menu isOpen={isOpen} onOpenChange={onOpenChange} pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Menu.Trigger
        ref={trigger}
        isDisabled
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={StyleSheet.absoluteFill}
        onLayout={() => {
          if (takePendingOpen()) open();
        }}
      />
      <Menu.Portal>
        <Menu.Overlay />
        <Menu.Content
          presentation="popover"
          placement={room?.placement ?? "bottom"}
          align="start"
          className="w-64"
          style={scrolls ? { maxHeight: room?.maxHeight ?? height - safeArea.top - safeArea.bottom - 24 } : undefined}
        >
          {title ? (
            <Menu.Label className="mb-2" numberOfLines={3} style={{ color: colors.muted }}>
              {title}
            </Menu.Label>
          ) : null}
          {scrolls ? <ScrollView>{items}</ScrollView> : items}
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  );
}
