import { useState } from "react";
import {
  useCheckScreenroomProvider,
  useRequestScreenroomUpload,
  useUploadScreenroomVideo,
  useSelectScreenroomVideo,
  useUpdateScreenroomProviderSecret,
  type UploadInputContentType,
  type ProviderStatus,
} from "@workspace/api-client-react";
import { RefreshCw, UploadCloud, KeyRound } from "lucide-react";
import { PageHead } from "@/components/admin-shell";
import { Panel, Pill, Empty, ErrorState } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useDashboard, useRefreshDashboard } from "@/lib/use-dashboard";
import { ago, errMsg, fileProblem, mb, putFile } from "@/lib/screen";
import { cn } from "@/lib/utils";

const ID_RE = /^[a-zA-Z0-9_-]{1,200}$/;

function ProviderKeyDialog({
  provider,
  open,
  onOpenChange,
}: {
  provider: ProviderStatus;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [apiSecret, setApiSecret] = useState("");
  const saveSecret = useUpdateScreenroomProviderSecret();
  const refresh = useRefreshDashboard();
  const { toast } = useToast();

  const submit = (nextSecret: string | null) => {
    saveSecret.mutate(
      { data: { apiSecret: nextSecret } },
      {
        onSuccess: (status) => {
          refresh();
          setApiSecret("");
          onOpenChange(false);
          toast({
            title: nextSecret ? "VdoCipher API key updated" : "Reverted to workspace secret",
            description: status.message,
            variant: status.connected ? "default" : "destructive",
          });
        },
        onError: (e) => toast({ title: "Could not update API key", description: errMsg(e), variant: "destructive" }),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) setApiSecret(""); onOpenChange(next); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">VdoCipher API key</DialogTitle>
          <DialogDescription>
            Paste a VdoCipher API secret to switch accounts live without republishing. Keys are encrypted at rest and never shown back.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (apiSecret.trim()) submit(apiSecret.trim());
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="vdo-secret">New API secret</Label>
            <Input
              id="vdo-secret"
              type="password"
              autoComplete="new-password"
              value={apiSecret}
              onChange={(e) => setApiSecret(e.target.value)}
              placeholder="Paste VdoCipher API secret"
              data-testid="input-vdocipher-secret"
            />
            <p className="text-xs text-muted-foreground">
              Currently using:{" "}
              <span className="font-medium text-foreground">
                {provider.secretSource === "custom"
                  ? "Custom admin key"
                  : provider.secretSource === "environment"
                    ? "Workspace secret"
                    : "Not configured"}
              </span>
            </p>
          </div>
          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            {provider.secretSource === "custom" ? (
              <Button
                type="button"
                variant="outline"
                disabled={saveSecret.isPending}
                onClick={() => submit(null)}
                data-testid="button-reset-vdocipher-secret"
              >
                Use workspace secret
              </Button>
            ) : <span />}
            <Button type="submit" disabled={!apiSecret.trim() || saveSecret.isPending} data-testid="button-save-vdocipher-secret">
              {saveSecret.isPending ? "Saving & testing" : "Save & test key"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminVideos() {
  const { data, isLoading, error, refetch } = useDashboard();
  const check = useCheckScreenroomProvider();
  const request = useRequestScreenroomUpload();
  const upload = useUploadScreenroomVideo();
  const select = useSelectScreenroomVideo();
  const refresh = useRefreshDashboard();
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [videoId, setVideoId] = useState("");
  const [sourceTab, setSourceTab] = useState<"upload" | "existing">("upload");
  const [keyDialogOpen, setKeyDialogOpen] = useState(false);
  const [phase, setPhase] = useState<"idle" | "ticket" | "upload" | "queue">("idle");

  if (error) return <ErrorState message={errMsg(error)} onRetry={() => refetch()} />;
  if (isLoading || !data) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-40" /><Skeleton className="h-72" /></div>;

  const { provider, jobs, trialCopyLimit, event } = data;
  const problem = fileProblem(file);
  const busy = phase !== "idle" || select.isPending;
  const full = provider.videoCount >= trialCopyLimit;
  const idOk = ID_RE.test(videoId.trim());

  const run = async () => {
    if (!file) return;
    try {
      setPhase("ticket");
      const ticket = await request.mutateAsync({ data: { name: file.name, size: file.size, contentType: file.type as UploadInputContentType } });
      setPhase("upload");
      await putFile(ticket.uploadURL, file);
      setPhase("queue");
      await upload.mutateAsync({ data: { uploadId: ticket.id } });
      toast({ title: "Upload queued", description: "Invited viewers can play when the new video is ready." });
      setFile(null);
    } catch (e) {
      toast({ title: "Upload failed", description: errMsg(e), variant: "destructive" });
    } finally {
      setPhase("idle");
      refresh();
    }
  };

  const choose = () =>
    select.mutate({ data: { videoId: videoId.trim() } }, {
      onSuccess: () => { setVideoId(""); refresh(); toast({ title: "Video selected", description: "Active viewers can play it as soon as it is ready." }); },
      onError: (e) => { refresh(); toast({ title: "Could not select video", description: errMsg(e), variant: "destructive" }); },
    });

  return (
    <>
      <PageHead
        kicker="Video"
        title="Shared video"
        sub="One video for all guests. Each guest sees their own viewer ID on it."
        action={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setKeyDialogOpen(true)} data-testid="button-open-vdocipher-key">
              <KeyRound className="mr-1.5 h-3.5 w-3.5" />API key
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={check.isPending}
              data-testid="button-check-provider"
              onClick={() => check.mutate(undefined, { onSuccess: (s) => { refresh(); toast({ title: "Provider synced", description: s.message }); }, onError: (e) => toast({ title: "Sync failed", description: errMsg(e), variant: "destructive" }) })}
            >
              <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", check.isPending && "animate-spin")} />Sync
            </Button>
          </div>
        }
      />

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Panel kicker="Current" title={event.videoId ? "Video set" : "No video yet"}>
          {event.videoId ? (
            <div className="flex flex-wrap items-center gap-3">
              <code className="font-mono text-sm" data-testid="text-video-id">{event.videoId}</code>
              <Pill tone={event.videoStatus === "ready" ? "wine" : "muted"} testId="status-video">{event.videoStatus}</Pill>
            </div>
          ) : <p className="text-sm text-muted-foreground">Upload a file or enter an existing provider video ID below.</p>}
        </Panel>
        <Panel
          kicker="Provider"
          title={provider.connected ? "Connected" : "Not connected"}
          action={
            <Pill tone={provider.secretSource === "custom" ? "wine" : "muted"} testId="pill-secret-source">
              {provider.secretSource === "custom" ? "Custom key" : provider.secretSource === "environment" ? "Workspace key" : "No key"}
            </Pill>
          }
        >
          <p className="text-sm text-muted-foreground" data-testid="text-provider-message">{provider.message}</p>
          <p className="mt-2 text-xs text-muted-foreground" data-testid="text-provider-count">{provider.videoCount} of {trialCopyLimit} provider video slots used.</p>
        </Panel>
      </div>

      <div className="mb-6">
        <Panel
          kicker="Source"
          title="Set or replace video"
          action={
            <div className="inline-flex gap-1 rounded-md border border-border bg-muted/40 p-0.5" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={sourceTab === "upload"}
                onClick={() => setSourceTab("upload")}
                data-testid="tab-video-upload"
                className={cn("rounded px-2.5 py-1 text-xs font-medium transition-colors", sourceTab === "upload" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
              >
                Upload file
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sourceTab === "existing"}
                onClick={() => setSourceTab("existing")}
                data-testid="tab-video-existing"
                className={cn("rounded px-2.5 py-1 text-xs font-medium transition-colors", sourceTab === "existing" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
              >
                Existing ID
              </button>
            </div>
          }
        >
          {sourceTab === "upload" ? (
            <div>
              <label className={cn("flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed px-6 py-8 text-center transition-colors", file ? "border-primary/50 bg-primary/5" : "border-border hover:border-primary/40")}>
                <UploadCloud className="h-6 w-6 text-primary" />
                <span className="mt-2 text-sm font-medium">{file ? file.name : "Choose a video file"}</span>
                <span className="text-xs text-muted-foreground">{file ? mb(file.size) : "MP4, WebM or MOV, up to 100 MB, under 5 min, up to 1080p"}</span>
                <input type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" className="sr-only" disabled={busy} onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="input-video-file" />
              </label>
              {problem && <p className="mt-2 text-xs text-destructive">{problem}</p>}
              {full && <p className="mt-2 text-xs text-destructive">All provider video slots are used.</p>}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <Button disabled={!file || !!problem || busy || full} onClick={run} data-testid="button-upload-video">
                  {phase === "ticket" ? "Requesting upload" : phase === "upload" ? "Uploading file" : phase === "queue" ? "Queuing" : "Upload"}
                </Button>
                <p className="text-xs text-muted-foreground">Replacing stops active playback. Old provider videos are retained and still count toward slots.</p>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); if (idOk && !busy) choose(); }} className="space-y-3">
              <Input value={videoId} maxLength={200} onChange={(e) => setVideoId(e.target.value)} placeholder="VdoCipher video ID" className="max-w-md font-mono" data-testid="input-video-id" />
              {videoId && !idOk && <p className="text-xs text-destructive">Letters, numbers, dashes and underscores only.</p>}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button type="submit" disabled={!idOk || busy} data-testid="button-select-video">{select.isPending ? "Selecting" : "Use this video"}</Button>
                <p className="text-xs text-muted-foreground">Select any video already uploaded to the connected VdoCipher account.</p>
              </div>
            </form>
          )}
        </Panel>
      </div>

      <Panel kicker="Jobs" title="Upload progress">
        {jobs.length === 0 ? <Empty title="No jobs yet." body="Uploads show progress here, refreshed every few seconds." /> : (
          <ul className="divide-y divide-border">
            {jobs.map((j) => (
              <li key={j.id} className="py-3" data-testid={`row-job-${j.id}`}>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span>{j.message}</span>
                  <Pill tone={j.status === "failed" ? "danger" : j.status === "completed" ? "ink" : "wine"}>{j.status}</Pill>
                </div>
                <Progress value={j.total ? (j.completed / j.total) * 100 : 0} className="mt-2 h-1.5" />
                <p className="mt-1 font-mono text-[11px] text-muted-foreground">{j.completed}/{j.total} &middot; {ago(j.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <ProviderKeyDialog provider={provider} open={keyDialogOpen} onOpenChange={setKeyDialogOpen} />
    </>
  );
}
