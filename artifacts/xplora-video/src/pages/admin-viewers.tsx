import { useMemo, useState } from "react";
import {
  useCreateScreenroomViewer,
  useUpdateScreenroomViewer,
  useDeleteScreenroomViewer,
  useApproveScreenroomRegistration,
  useUpdateScreenroomEvent,
  type Event,
  type Viewer,
  type RegisteredUser,
  type ActiveSession,
} from "@workspace/api-client-react";
import { Plus, Link2, Trash2, Check, UserCheck, Radio, RefreshCw, Search, AlertTriangle, SlidersHorizontal } from "lucide-react";
import { PageHead } from "@/components/admin-shell";
import { Panel, Pill, Empty, ErrorState } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useDashboard, useRefreshDashboard } from "@/lib/use-dashboard";
import { ago, basePath, errMsg, stamp } from "@/lib/screen";
import { cn } from "@/lib/utils";

const DEFAULT_SEAT_LIMIT = 20;

function EditSeatLimit({ event, open, onOpenChange }: { event: Event; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [value, setValue] = useState(String(event.seatLimit ?? DEFAULT_SEAT_LIMIT));
  const update = useUpdateScreenroomEvent();
  const refresh = useRefreshDashboard();
  const { toast } = useToast();
  const parsed = Number(value);
  const valid = Number.isInteger(parsed) && parsed >= 1 && parsed <= 500;
  const submit = () =>
    update.mutate(
      {
        data: {
          title: event.title,
          description: event.description,
          rulebookUrl: event.rulebookUrl ?? "",
          seatLimit: parsed,
          startsAt: null,
          endsAt: null,
          status: "open",
          visibleWatermark: true,
        },
      },
      {
        onSuccess: (updated) => {
          refresh();
          toast({ title: `Seat limit updated to ${updated.seatLimit}` });
          onOpenChange(false);
        },
        onError: (e) => toast({ title: "Could not update seat limit", description: errMsg(e), variant: "destructive" }),
      },
    );

  return (
    <Dialog open={open} onOpenChange={(next) => { if (next) setValue(String(event.seatLimit ?? DEFAULT_SEAT_LIMIT)); onOpenChange(next); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Edit seat limit</DialogTitle>
          <DialogDescription>Set how many viewers can be on the access list at once (1–500). Existing viewers are never removed when lowering the limit.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid) submit(); }}>
          <div className="space-y-1.5">
            <Label htmlFor="viewer-seat-limit">Maximum seats</Label>
            <Input
              id="viewer-seat-limit"
              type="number"
              min={1}
              max={500}
              step={1}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              data-testid="input-dialog-seat-limit"
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!valid || update.isPending} data-testid="button-save-seat-limit">
              {update.isPending ? "Saving" : "Save limit"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SessionPill({ state, count }: { state?: "watching" | "signed_in" | "offline"; count?: number }) {
  if (state === "watching") {
    return (
      <Pill tone="wine">
        <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
        Watching now
      </Pill>
    );
  }
  if (state === "signed_in") {
    return (
      <Pill tone="brass">
        Signed in{count && count > 1 ? ` (${count})` : ""}
      </Pill>
    );
  }
  return <Pill tone="muted">Offline</Pill>;
}

function AccessPill({ status }: { status: RegisteredUser["accessStatus"] }) {
  if (status === "admin") return <Pill tone="ink">Organizer</Pill>;
  if (status === "approved") return <Pill tone="wine">Approved</Pill>;
  if (status === "paused") return <Pill tone="danger">Paused</Pill>;
  return <Pill tone="brass">Pending</Pill>;
}

function AddViewer({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const create = useCreateScreenroomViewer();
  const refresh = useRefreshDashboard();
  const { toast } = useToast();
  const valid = name.trim() && /^\S+@\S+\.\S+$/.test(email.trim());
  const submit = () =>
    create.mutate({ data: { name: name.trim(), email: email.trim().toLowerCase() } }, {
      onSuccess: (v) => { refresh(); toast({ title: `${v.name} added to the list` }); setName(""); setEmail(""); onOpenChange(false); },
      onError: (e) => toast({ title: "Could not add guest", description: errMsg(e), variant: "destructive" }),
    });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Add a guest</DialogTitle>
          <DialogDescription>Pre-approve an email before they register, or approve registered users directly from Pending approval. Nothing is emailed automatically.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid) submit(); }}>
          <div className="space-y-1.5"><Label htmlFor="vn">Name</Label><Input id="vn" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} data-testid="input-viewer-name" /></div>
          <div className="space-y-1.5"><Label htmlFor="ve">Email</Label><Input id="ve" type="email" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="input-viewer-email" /></div>
          <DialogFooter><Button type="submit" disabled={!valid || create.isPending} data-testid="button-submit-viewer">{create.isPending ? "Adding" : "Add to list"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ViewerRow({ v, onDelete }: { v: Viewer; onDelete: () => void }) {
  const update = useUpdateScreenroomViewer();
  const refresh = useRefreshDashboard();
  const { toast } = useToast();
  return (
    <tr className="border-b border-border/70 last:border-0 hover:bg-muted/40" data-testid={`row-viewer-${v.id}`}>
      <td className="py-3 pl-5 pr-3">
        <p className="font-medium">{v.name}</p>
        <p className="text-xs text-muted-foreground">{v.email}</p>
        {v.registered === false && <p className="mt-0.5 text-[11px] text-muted-foreground">Not registered yet</p>}
        {v.registered === true && v.emailVerified === false && <p className="mt-0.5 text-[11px] text-destructive">Email not verified</p>}
      </td>
      <td className="px-3">
        <SessionPill state={v.sessionState} />
        {v.sessionState === "watching" && v.watchingHeartbeatAt && (
          <span className="mt-0.5 block text-[11px] text-muted-foreground">seen {ago(v.watchingHeartbeatAt)}</span>
        )}
      </td>
      <td className="px-3 font-mono text-xs text-muted-foreground">{v.watermarkId}</td>
      <td className="px-3 text-sm">{v.views}<span className="block text-xs text-muted-foreground">{ago(v.lastViewedAt)}</span></td>
      <td className="px-3">
        <Switch checked={v.active} disabled={update.isPending} data-testid={`switch-active-${v.id}`}
          onCheckedChange={(active) => update.mutate({ id: v.id, data: { active } }, {
            onSuccess: () => { refresh(); toast({ title: active ? `${v.name} can authorize playback` : `${v.name} paused`, description: active ? undefined : "New sessions are blocked. A session already playing may continue briefly." }); },
            onError: (e) => toast({ title: "Could not update", description: errMsg(e), variant: "destructive" }),
          })} />
      </td>
      <td className="pr-5 text-right">
        <Button variant="ghost" size="icon" onClick={onDelete} data-testid={`button-delete-${v.id}`} aria-label="Remove guest"><Trash2 className="h-4 w-4 text-destructive" /></Button>
      </td>
    </tr>
  );
}

function ApproveButton({
  userId,
  name,
  label = "Approve",
  disabled,
  approvingId,
  onApprove,
}: {
  userId: string;
  name: string;
  label?: string;
  disabled?: boolean;
  approvingId: string | null;
  onApprove: (userId: string, name: string) => void;
}) {
  const busy = approvingId === userId;
  return (
    <Button
      size="sm"
      disabled={disabled || busy}
      onClick={() => onApprove(userId, name)}
      data-testid={`button-approve-${userId}`}
    >
      <UserCheck className="mr-1.5 h-3.5 w-3.5" />
      {busy ? "Approving" : label}
    </Button>
  );
}

type SectionTab = "access" | "pending" | "sessions" | "registered";
type DirectoryFilter = "all" | "pending" | "approved" | "paused" | "in_session";

export default function AdminViewers() {
  const { data, isLoading, isFetching, error, refetch } = useDashboard();
  const [section, setSection] = useState<SectionTab>("access");
  const [adding, setAdding] = useState(false);
  const [editingSeats, setEditingSeats] = useState(false);
  const [target, setTarget] = useState<Viewer | null>(null);
  const [copied, setCopied] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<DirectoryFilter>("all");
  const [search, setSearch] = useState("");
  const del = useDeleteScreenroomViewer();
  const approve = useApproveScreenroomRegistration();
  const refresh = useRefreshDashboard();
  const { toast } = useToast();
  const link = `${window.location.origin}${basePath}/view`;

  const viewers = data?.viewers ?? [];
  const registeredUsers = data?.registeredUsers ?? [];
  const activeSessions = data?.activeSessions ?? [];
  const directoryWarning = data?.directoryWarning ?? null;
  const seatLimit = data?.event.seatLimit ?? DEFAULT_SEAT_LIMIT;
  const full = viewers.length >= seatLimit;

  const pendingUsers = useMemo(
    () => registeredUsers.filter((u) => u.accessStatus === "pending"),
    [registeredUsers],
  );

  const activeViewers = viewers.filter((v) => v.active).length;
  const watchingCount = activeSessions.filter((s) => s.state === "watching").length;
  const signedInCount = activeSessions.filter((s) => s.state === "signed_in").length;

  const filteredRegistered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return registeredUsers.filter((u) => {
      if (filter === "pending" && u.accessStatus !== "pending") return false;
      if (filter === "approved" && u.accessStatus !== "approved" && u.accessStatus !== "admin") return false;
      if (filter === "paused" && u.accessStatus !== "paused") return false;
      if (filter === "in_session" && u.sessionState === "offline") return false;
      if (!q) return true;
      return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    });
  }, [registeredUsers, filter, search]);

  const handleApprove = (userId: string, name: string) => {
    setApprovingId(userId);
    approve.mutate(
      { userId },
      {
        onSuccess: (v) => {
          refresh();
          toast({ title: `${v.name} approved`, description: "They can now press Play on the viewing page." });
        },
        onError: (e) => {
          toast({ title: `Could not approve ${name}`, description: errMsg(e), variant: "destructive" });
        },
        onSettled: () => setApprovingId(null),
      },
    );
  };

  if (error) return <ErrorState message={errMsg(error)} onRetry={() => refetch()} />;

  return (
    <>
      <PageHead
        kicker="Access & sessions"
        title="Viewers"
        sub="Manage access, approve newly registered accounts, and see live sessions."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              title={`Copy lobby link: ${link}`}
              data-testid="button-copy-link"
              onClick={() => navigator.clipboard.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); })}
            >
              {copied ? <Check className="mr-1.5 h-3.5 w-3.5" /> : <Link2 className="mr-1.5 h-3.5 w-3.5" />}
              {copied ? "Copied link" : "Lobby link"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} data-testid="button-refresh-viewers">
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />Refresh
            </Button>
            <Button size="sm" onClick={() => setAdding(true)} disabled={full || isLoading} data-testid="button-add-viewer">
              <Plus className="mr-1 h-4 w-4" />Add guest
            </Button>
          </div>
        }
      />

      {directoryWarning && (
        <div className="mb-5 flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive" data-testid="banner-directory-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{directoryWarning}</span>
        </div>
      )}

      <div className="mb-6 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-card-border bg-border sm:grid-cols-3">
        <button
          type="button"
          onClick={() => setSection("access")}
          className={cn("bg-card p-4 text-left transition-colors hover:bg-muted/40", section === "access" && "ring-1 ring-inset ring-primary/40")}
          data-testid="summary-access"
        >
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Who has access</p>
          <p className="mt-1 font-display text-3xl">{activeViewers}</p>
          <p className="text-xs text-muted-foreground">{viewers.length} of {seatLimit} seats used</p>
        </button>
        <button
          type="button"
          onClick={() => setSection("pending")}
          className={cn("bg-card p-4 text-left transition-colors hover:bg-muted/40", section === "pending" && "ring-1 ring-inset ring-primary/40")}
          data-testid="summary-pending"
        >
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Pending approval</p>
          <p className="mt-1 font-display text-3xl">{pendingUsers.length}</p>
          <p className="text-xs text-muted-foreground">{pendingUsers.length > 0 ? "awaiting review" : "all reviewed"}</p>
        </button>
        <button
          type="button"
          onClick={() => setSection("sessions")}
          className={cn("bg-card p-4 text-left transition-colors hover:bg-muted/40", section === "sessions" && "ring-1 ring-inset ring-primary/40")}
          data-testid="summary-sessions"
        >
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">In session now</p>
          <p className="mt-1 font-display text-3xl">{activeSessions.length}</p>
          <p className="text-xs text-muted-foreground">{watchingCount} watching &middot; {signedInCount} signed in</p>
        </button>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-muted/40 p-1" role="tablist" aria-label="Viewer sections">
          {(
            [
              ["access", `Has access (${viewers.length})`],
              ["pending", `Pending (${pendingUsers.length})`],
              ["sessions", `In session (${activeSessions.length})`],
              ["registered", `All registered (${registeredUsers.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={section === key}
              onClick={() => setSection(key)}
              data-testid={`tab-section-${key}`}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                section === key
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {data?.event && (
          <Button variant="outline" size="sm" onClick={() => setEditingSeats(true)} data-testid="button-edit-seat-limit">
            <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />Seat limit: {seatLimit}
          </Button>
        )}
      </div>

      {section === "access" && (
        <Panel kicker={`${activeViewers} active · ${viewers.length} of ${seatLimit} seats`} title="Who has access">
          {isLoading ? (
            <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : viewers.length === 0 ? (
            <Empty
              title="No approved viewers yet."
              body="Approve a newly registered user from Pending, or add a guest by name and email in advance."
              action={<Button onClick={() => setAdding(true)} data-testid="button-add-first-viewer">Add guest</Button>}
            />
          ) : (
            <div className="-m-5 overflow-x-auto">
              <table className="w-full min-w-[660px] text-left text-sm" data-testid="table-viewers">
                <thead>
                  <tr className="border-b border-border font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                    <th className="py-2.5 pl-5 pr-3 font-normal">Guest</th>
                    <th className="px-3 font-normal">Session</th>
                    <th className="px-3 font-normal">Viewer ID</th>
                    <th className="px-3 font-normal">Authorizations</th>
                    <th className="px-3 font-normal">Access</th>
                    <th className="pr-5" />
                  </tr>
                </thead>
                <tbody>{viewers.map((v) => <ViewerRow key={v.id} v={v} onDelete={() => setTarget(v)} />)}</tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {section === "pending" && (
        <Panel
          kicker={`${pendingUsers.length} awaiting review`}
          title="Pending approval"
          action={<Pill tone={pendingUsers.length > 0 ? "brass" : "muted"} testId="pill-pending-count">{pendingUsers.length} pending</Pill>}
        >
          {isLoading ? (
            <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : pendingUsers.length === 0 ? (
            <Empty
              title="No one waiting for approval."
              body="Share the lobby link with guests. Anyone who registers will appear here for one-click approval."
            />
          ) : (
            <>
              <div className="-m-5 overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-sm" data-testid="table-pending-approvals">
                  <thead>
                    <tr className="border-b border-border font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                      <th className="py-2.5 pl-5 pr-3 font-normal">Registered user</th>
                      <th className="px-3 font-normal">Email status</th>
                      <th className="px-3 font-normal">Session</th>
                      <th className="px-3 font-normal">Registered</th>
                      <th className="pr-5 text-right font-normal">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingUsers.map((u) => (
                      <tr key={u.userId} className="border-b border-border/70 last:border-0 hover:bg-muted/40" data-testid={`row-pending-${u.userId}`}>
                        <td className="py-3 pl-5 pr-3">
                          <p className="font-medium">{u.name}</p>
                          <p className="text-xs text-muted-foreground">{u.email || "No email"}</p>
                        </td>
                        <td className="px-3">
                          {u.emailVerified ? <Pill tone="muted">Verified</Pill> : <Pill tone="danger">Unverified</Pill>}
                        </td>
                        <td className="px-3">
                          <SessionPill state={u.sessionState} count={u.activeSessionCount} />
                        </td>
                        <td className="px-3 text-xs text-muted-foreground" title={stamp(u.registeredAt)}>
                          {ago(u.registeredAt)}
                        </td>
                        <td className="pr-5 text-right">
                          <ApproveButton
                            userId={u.userId}
                            name={u.name}
                            disabled={full || !u.email}
                            approvingId={approvingId}
                            onApprove={handleApprove}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {full && (
                <p className="mt-4 text-xs text-destructive">All {seatLimit} viewer seats are filled. Increase the seat limit or remove an existing guest before approving another account.</p>
              )}
            </>
          )}
        </Panel>
      )}

      {section === "sessions" && (
        <Panel
          kicker={isLoading ? "Checking" : `${watchingCount} watching · ${signedInCount} signed in`}
          title="In session right now"
          action={<Pill tone={activeSessions.length > 0 ? "wine" : "muted"} testId="pill-active-sessions"><Radio className="h-3 w-3" />{activeSessions.length} live</Pill>}
        >
          {isLoading ? (
            <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-11" />)}</div>
          ) : activeSessions.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="empty-active-sessions">No active sessions right now. Watching heartbeats and signed-in accounts appear here automatically.</p>
          ) : (
            <div className="-m-5 overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-sm" data-testid="table-active-sessions">
                <thead>
                  <tr className="border-b border-border font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                    <th className="py-2.5 pl-5 pr-3 font-normal">Account</th>
                    <th className="px-3 font-normal">Session</th>
                    <th className="px-3 font-normal">Access</th>
                    <th className="px-3 font-normal">Last active</th>
                    <th className="pr-5" />
                  </tr>
                </thead>
                <tbody>
                  {activeSessions.map((s: ActiveSession) => (
                    <tr key={s.key} className="border-b border-border/70 last:border-0 hover:bg-muted/40" data-testid={`row-session-${s.key}`}>
                      <td className="py-3 pl-5 pr-3">
                        <p className="font-medium">{s.name}</p>
                        <p className="text-xs text-muted-foreground">{s.email}</p>
                      </td>
                      <td className="px-3">
                        <SessionPill state={s.state} count={s.activeSessionCount} />
                      </td>
                      <td className="px-3">
                        {s.role === "admin" ? <Pill tone="ink">Organizer</Pill> : s.hasAccess ? <Pill tone="wine">Has access</Pill> : <Pill tone="brass">No access</Pill>}
                      </td>
                      <td className="px-3 text-xs text-muted-foreground" title={stamp(s.lastSeenAt)}>
                        {ago(s.lastSeenAt)}
                      </td>
                      <td className="pr-5 text-right">
                        {!s.hasAccess && s.role !== "admin" && s.userId && (
                          <ApproveButton
                            userId={s.userId}
                            name={s.name}
                            disabled={full && !s.viewerId}
                            approvingId={approvingId}
                            onApprove={handleApprove}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {section === "registered" && (
        <Panel
          kicker={`${registeredUsers.length} accounts`}
          title="All registered users"
          action={
            <div className="relative w-48">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                className="h-8 pl-8 text-xs"
                placeholder="Search name or email"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                data-testid="input-search-registered"
              />
            </div>
          }
        >
          <div className="mb-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter registered users">
            {(
              [
                ["all", `All (${registeredUsers.length})`],
                ["pending", `Pending (${pendingUsers.length})`],
                ["approved", `Approved (${registeredUsers.filter((u) => u.accessStatus === "approved" || u.accessStatus === "admin").length})`],
                ["paused", `Paused (${registeredUsers.filter((u) => u.accessStatus === "paused").length})`],
                ["in_session", `In session (${registeredUsers.filter((u) => u.sessionState !== "offline").length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                onClick={() => setFilter(key)}
                data-testid={`tab-registered-${key}`}
                className={cn(
                  "rounded-full border px-3 py-1 font-mono text-[10.5px] uppercase tracking-wider transition-colors",
                  filter === key
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {isLoading ? (
            <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : filteredRegistered.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground" data-testid="empty-registered-users">
              {search || filter !== "all" ? "No registered accounts match this filter." : "No registered accounts found."}
            </p>
          ) : (
            <div className="-mx-5 -mb-5 overflow-x-auto border-t border-border/70">
              <table className="w-full min-w-[660px] text-left text-sm" data-testid="table-registered-users">
                <thead>
                  <tr className="border-b border-border font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                    <th className="py-2.5 pl-5 pr-3 font-normal">Account</th>
                    <th className="px-3 font-normal">Access</th>
                    <th className="px-3 font-normal">Session</th>
                    <th className="px-3 font-normal">Registered</th>
                    <th className="px-3 font-normal">Last sign-in</th>
                    <th className="pr-5 text-right font-normal">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRegistered.map((u) => (
                    <tr key={u.userId} className="border-b border-border/70 last:border-0 hover:bg-muted/40" data-testid={`row-registered-${u.userId}`}>
                      <td className="py-3 pl-5 pr-3">
                        <p className="font-medium">{u.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {u.email || "No email"}
                          {!u.emailVerified && <span className="ml-1.5 text-destructive">(unverified)</span>}
                        </p>
                      </td>
                      <td className="px-3">
                        <AccessPill status={u.accessStatus} />
                      </td>
                      <td className="px-3">
                        <SessionPill state={u.sessionState} count={u.activeSessionCount} />
                      </td>
                      <td className="px-3 text-xs text-muted-foreground" title={stamp(u.registeredAt)}>
                        {ago(u.registeredAt)}
                      </td>
                      <td className="px-3 text-xs text-muted-foreground" title={stamp(u.lastSignInAt)}>
                        {ago(u.lastSignInAt)}
                      </td>
                      <td className="pr-5 text-right">
                        {u.accessStatus === "pending" && (
                          <ApproveButton
                            userId={u.userId}
                            name={u.name}
                            disabled={full || !u.email}
                            approvingId={approvingId}
                            onApprove={handleApprove}
                          />
                        )}
                        {u.accessStatus === "paused" && (
                          <ApproveButton
                            userId={u.userId}
                            name={u.name}
                            label="Restore"
                            approvingId={approvingId}
                            onApprove={handleApprove}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      <AddViewer open={adding} onOpenChange={setAdding} />
      {data?.event && <EditSeatLimit event={data.event} open={editingSeats} onOpenChange={setEditingSeats} />}
      <AlertDialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-2xl">Remove {target?.name}?</AlertDialogTitle>
            <AlertDialogDescription>This removes their access. The shared video is retained. Provider-issued licenses may persist briefly, so a session already playing may not stop instantly.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">Keep</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground" data-testid="button-confirm-delete"
              onClick={() => target && del.mutate({ id: target.id }, {
                onSuccess: () => { refresh(); toast({ title: "Guest removed" }); setTarget(null); },
                onError: (e) => toast({ title: "Could not remove", description: errMsg(e), variant: "destructive" }),
              })}>Remove access</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
