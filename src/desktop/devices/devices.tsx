import * as React from "react";
import { ChevronLeft, Info, Laptop, Loader2, RefreshCw, Smartphone } from "lucide-react";
import {
  api,
  type HistoryBatch,
  type HostStatus,
  type LanInfo,
  type NearbyPc,
  type PhoneView,
  type RelayView,
} from "../../shared/commands";
import { t, useLocale } from "../../shared/locales";
import { FirewallWarning } from "../../shared/firewall-warning";
import { LanStatusCard } from "../../shared/lan-status";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../../shared/ui/alert-dialog";
import { Button } from "../../shared/ui/button";
import { Card } from "../../shared/ui/card";
import { getOrCreateRoot } from "../../shared/ui/render";
import { showToast } from "../../shared/ui/toast";
import { DesktopFrame } from "../frame";
import { relativeTime } from "../history/history";

function isComputerName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes("pc") ||
    lower.includes("laptop") ||
    lower.includes("mac") ||
    lower.includes("desktop")
  );
}

function DeviceAvatar({ name }: { name: string }): React.JSX.Element {
  if (isComputerName(name)) {
    return <Laptop className="h-5 w-5 text-foreground" />;
  }
  return <Smartphone className="h-5 w-5 text-primary" />;
}

function latestTimeForDevice(phone: PhoneView, batches: HistoryBatch[]): string {
  const match = batches.find((b) =>
    b.phoneId ? b.phoneId === phone.id : b.phoneName === phone.name,
  );
  return match ? relativeTime(match.receivedAt) : t().noImagesYet;
}

function DesktopDevicesScreen({
  initialPhones,
  initialStatus,
  initialBatches,
  initialNearby,
  initialLan,
  onBack,
}: {
  initialPhones: PhoneView[];
  initialStatus: HostStatus;
  initialBatches: HistoryBatch[];
  initialNearby: NearbyPc[];
  initialLan: LanInfo;
  onBack: () => void;
}): React.JSX.Element {
  const en = useLocale();
  const [phones, setPhones] = React.useState<PhoneView[]>(initialPhones);
  const [status, setStatus] = React.useState<HostStatus>(initialStatus);
  const [batches, setBatches] = React.useState<HistoryBatch[]>(initialBatches);
  const [nearby, setNearby] = React.useState<NearbyPc[]>(initialNearby);
  const [discovering, setDiscovering] = React.useState<boolean>(true);
  const [lanInfo, setLanInfo] = React.useState<LanInfo>(initialLan);
  const [showQr, setShowQr] = React.useState<boolean>(false);
  const [relay, setRelay] = React.useState<RelayView | null>(null);
  const [showLan, setShowLan] = React.useState<boolean>(false);

  const refresh = React.useCallback(async () => {
    setDiscovering(true);
    void api.getRelay().then(setRelay);
    try {
      const [nextPhones, nextStatus, nextBatches, nextNearby, nextLan] =
        await Promise.all([
          api.listPhones(),
          api.hostStatus(),
          api.listHistory(),
          api.discoverNearbyPcs().catch(() => [] as NearbyPc[]),
          api.lanInfo(),
        ]);
      setPhones(nextPhones);
      setStatus(nextStatus);
      setBatches(nextBatches);
      setNearby(nextNearby);
      setLanInfo(nextLan);
    } finally {
      setDiscovering(false);
    }
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    setDiscovering(true);
    void api
      .discoverNearbyPcs()
      .then((found) => {
        if (!cancelled) {
          setNearby(found);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setDiscovering(false);
        }
      });
    void api.getRelay().then((next) => {
      if (!cancelled) {
        setRelay(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    const stopPair = api.onDevicePairEvent(() => {
      void refresh();
    });
    const stopLan = api.onLanChanged(() => {
      void refresh();
    });
    const stopRelay = api.onRelayChanged(() => {
      void refresh();
    });
    return () => {
      stopPair();
      stopLan();
      stopRelay();
    };
  }, [refresh]);

  const trustedPhones = phones.filter((p) => p.trust === "trusted");
  const pendingPhones = phones.filter((p) => p.trust === "pending");
  const lanOthers = nearby.filter((item) => item.pcId !== status.pcId);

  return (
    <DesktopFrame active="devices">
      <header className="grid min-h-9 grid-cols-[72px_1fr_72px] items-center gap-2.5">
        <Button
          variant="ghost"
          size="icon"
          aria-label={en.back}
          onClick={onBack}
        >
          <ChevronLeft className="h-5 w-5" />
        </Button>
        <h1 className="m-0 text-center text-lg font-semibold text-foreground">
          {en.devicesTitle}
        </h1>
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="icon"
            aria-label={en.networkInfo}
            title={en.networkInfo}
            aria-pressed={showLan}
            className={showLan ? "text-primary" : undefined}
            onClick={() => setShowLan((open) => !open)}
          >
            <Info className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={en.refreshNearby}
            title={en.refreshNearby}
            onClick={() => {
              void refresh();
            }}
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pt-1">
        {showLan ? <LanStatusCard info={lanInfo} /> : null}
        {status.firewallWarning ? (
          <FirewallWarning
            onAllow={() => {
              void api.allowFirewall().then(() => {
                showToast(en.firewallAllowed);
                return refresh();
              });
            }}
          />
        ) : null}
        <h2 className="mt-1.5 mb-0.5 text-base font-semibold text-foreground">
          {en.connected}
        </h2>
        <Card className="flex flex-col gap-1 border-transparent bg-accent px-3 py-2 shadow-none">
          {trustedPhones.length === 0 ? (
            <p className="px-1 py-2.5 text-sm text-muted-foreground">
              {en.noConnectedDevices}
            </p>
          ) : (
            trustedPhones.map((phone) => (
              <div
                key={phone.id}
                className="group flex min-h-10 items-center gap-2.5 py-1"
              >
                <DeviceAvatar name={phone.name} />
                <span className="min-w-0 flex-1 truncate text-base font-medium text-foreground">
                  {phone.name}
                </span>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {latestTimeForDevice(phone, batches)}
                </span>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="ghost"
                      size="xs"
                      className="text-destructive opacity-0 hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      {en.forget}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{en.forget}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {en.forgetPhone(phone.name)}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{en.cancel}</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onClick={() => {
                          void api.forgetPhone(phone.id).then(() => {
                            showToast(en.forgotComputer(phone.name));
                            return refresh();
                          });
                        }}
                      >
                        {en.forget}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            ))
          )}
        </Card>

        <h2 className="mt-1.5 mb-0.5 text-base font-semibold text-foreground">
          {en.inThisLan}
        </h2>
        <Card className="flex flex-col gap-1 border-transparent bg-muted px-3 py-2 shadow-none">
          {pendingPhones.length === 0 && lanOthers.length === 0 ? (
            discovering ? (
              <p className="flex items-center gap-2 px-1 py-2.5 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
                <span>{en.scanningNearby}</span>
              </p>
            ) : (
              <p className="px-1 py-2.5 text-sm text-muted-foreground">
                {en.noLanDevices}
              </p>
            )
          ) : (
            <>
              {pendingPhones.map((pending) => (
                <div
                  key={pending.id}
                  className="flex min-h-10 items-center gap-2.5 py-1"
                >
                  <DeviceAvatar name={pending.name} />
                  <span className="min-w-0 flex-1 truncate text-base font-medium text-foreground">
                    {pending.name}
                  </span>
                  {pending.sas ? (
                    <span
                      className="shrink-0 text-base font-bold tracking-[0.14em]"
                      title={en.compareCodeOnComputer(pending.sas)}
                    >
                      {pending.sas}
                    </span>
                  ) : null}
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="default"
                      size="xs"
                      onClick={() => {
                        void api.acceptPhone(pending.id).then(() => {
                          showToast(en.deviceConnectedToast(pending.name));
                          return refresh();
                        });
                      }}
                    >
                      {en.accept}
                    </Button>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        void api.rejectPhone(pending.id).then(refresh);
                      }}
                    >
                      {en.reject}
                    </Button>
                  </div>
                </div>
              ))}
              {lanOthers.map((item) => (
                <div
                  key={item.pcId}
                  className="flex min-h-10 items-center gap-2.5 py-1"
                >
                  <DeviceAvatar name={item.name} />
                  <span className="min-w-0 flex-1 truncate text-base font-medium text-foreground">
                    {item.name}
                  </span>
                  <span className="shrink-0 text-sm text-muted-foreground">
                    {`${item.host}:${item.port}`}
                  </span>
                </div>
              ))}
            </>
          )}
        </Card>

        <Button
          variant="secondary"
          className="mt-1 w-full font-semibold"
          onClick={() => setShowQr((prev) => !prev)}
        >
          {showQr ? en.hideQrPair : en.showQrPair}
        </Button>

        {showQr ? (
          <Card className="flex flex-col items-center gap-1 border-0 bg-muted p-3">
            <img
              src={`data:image/png;base64,${status.qrPngBase64}`}
              alt={en.pairPhone}
              className="h-39 w-39 rounded-lg"
            />
            <p className="text-sm font-medium">{status.pcName}</p>
            <p className="text-sm text-muted-foreground">{status.lanAddress}</p>
            {relay?.url ? (
              <p
                className={
                  relay.status.state === "connected"
                    ? "text-center text-xs font-medium text-primary"
                    : "text-center text-xs font-medium text-destructive"
                }
              >
                {relay.status.state === "connected"
                  ? en.relayReadyForQr
                  : en.relayNotReadyForQr}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {`${en.lanThisDevice}: ${lanInfo.ip}  ·  ${en.lanSubnet}: ${lanInfo.subnet}`}
            </p>
          </Card>
        ) : null}
      </div>
    </DesktopFrame>
  );
}

export async function mountPhones(
  root: HTMLElement,
  onBack: () => void,
): Promise<void> {
  // Nearby discovery listens on the network for most of a second, so the screen draws
  // without it and the list fills in when the search ends (see the effect in the screen).
  const [phones, status, batches, lan] = await Promise.all([
    api.listPhones(),
    api.hostStatus(),
    api.listHistory(),
    api.lanInfo(),
  ]);
  const reactRoot = getOrCreateRoot(root);
  reactRoot.render(
    <DesktopDevicesScreen
      initialPhones={phones}
      initialStatus={status}
      initialBatches={batches}
      initialNearby={[]}
      initialLan={lan}
      onBack={onBack}
    />,
  );
}
