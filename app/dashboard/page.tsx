"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight, BarChart3, Loader2, MessageSquare, MessagesSquare, Plus, Send, Sparkles, Users, Zap } from "lucide-react"
import { useInstagramSession } from "@/hooks/use-instagram-session"

interface DashboardStats {
  metrics: { totalAutomations: number; activeTriggers: number; audienceReached: number; messagesSent: number }
  recentActivity: Array<{ id: string; content: string; created_at: string; recipient?: { recipient_username: string } }>
}

export default function DashboardPage() {
  const { username, userId, isLoading: sessionLoading, error: sessionError } = useInstagramSession()
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (sessionLoading) return
    if (!userId) {
      setLoading(false)
      return
    }
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 15000)

    fetch(`/api/dashboard/stats?userId=${userId}`, { signal: controller.signal })
      .then(response => response.json())
      .then(data => { if (data && !data.error) setStats(data) })
      .catch(error => console.error("Failed to load dashboard stats", error))
      .finally(() => {
        clearTimeout(timeoutId)
        setLoading(false)
      })
  }, [userId, sessionLoading])

  if (sessionLoading || loading) return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>

  if (sessionError || !userId) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
        <h2 className="text-base font-semibold">Connection failed</h2>
        <p className="mt-2 max-w-md text-xs text-muted-foreground">{sessionError || "No active Instagram session found. Please connect your account again."}</p>
        <Link href="/" className="mt-5 inline-flex h-9 items-center rounded-full bg-primary px-5 text-xs font-medium text-primary-foreground hover:bg-primary/90">Back to home</Link>
      </div>
    )
  }

  const metrics = stats?.metrics
  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-8 px-5 py-8 sm:px-8 sm:py-10 lg:px-12">
      <header className="flex flex-col justify-between gap-5 rounded-2xl border border-border bg-card/60 p-6 sm:flex-row sm:items-center">
        <div className="flex items-center gap-4">
          <img
            src="/brand-logo.png"
            alt="Aura Farming Automation"
            className="size-14 shrink-0 rounded-2xl object-cover ring-1 ring-border"
          />
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              <Sparkles className="size-3 text-primary" />
              Aura Farming Automation
            </span>
            <h1 className="mt-2 text-2xl font-semibold leading-tight tracking-[-0.03em] sm:text-3xl">
              Hey, {username || "creator"}
            </h1>
            <p className="mt-1 text-xs text-muted-foreground sm:text-[13px]">
              Here&apos;s what&apos;s happening with your Instagram automation.
            </p>
          </div>
        </div>
        <Link
          href="/dashboard/automations"
          className="inline-flex h-10 w-fit shrink-0 items-center gap-2 rounded-full bg-primary px-5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <Plus className="size-3.5" />
          Create workflow
        </Link>
      </header>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Account summary">
        <Metric label="Workflows" value={metrics?.totalAutomations ?? 0} icon={Zap} hint="Total automation rules" />
        <Metric label="Active triggers" value={metrics?.activeTriggers ?? 0} icon={Sparkles} hint="Currently live" />
        <Metric label="Messages sent" value={metrics?.messagesSent ?? 0} icon={Send} hint="Automated DMs delivered" />
        <Metric label="People reached" value={metrics?.audienceReached ?? 0} icon={Users} hint="Unique conversations" />
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Quick actions">
        <QuickAction href="/dashboard/automations" icon={Zap} title="Auto replies" description="Manage comment-to-DM triggers" />
        <QuickAction href="/dashboard/inbox" icon={MessagesSquare} title="Conversations" description="View and reply to live DMs" />
        <QuickAction href="/dashboard/ice-breakers" icon={MessageSquare} title="Conversation starters" description="Configure DM ice breakers" />
        <QuickAction href="/dashboard/analytics" icon={BarChart3} title="Insights" description="Track automation performance" />
      </section>

      <section className="overflow-hidden rounded-2xl border border-border bg-card/40">
        <div className="flex items-center justify-between gap-4 border-b border-border px-6 py-5">
          <div>
            <h2 className="text-sm font-semibold">Recent conversations</h2>
            <p className="mt-1 text-xs text-muted-foreground">Latest replies sent by your workflows</p>
          </div>
          <Link href="/dashboard/inbox" className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
            View all
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <div className="divide-y divide-border px-6">
          {stats?.recentActivity?.length ? (
            stats.recentActivity.slice(0, 6).map(message => (
              <div key={message.id} className="flex items-center gap-3 py-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary">
                  <MessageSquare className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">@{message.recipient?.recipient_username || "instagram_user"}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{message.content}</p>
                </div>
                <time className="text-xs text-muted-foreground">
                  {new Date(message.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </time>
              </div>
            ))
          ) : (
            <EmptyState icon={MessageSquare} title="Quiet for now." description="Your automated conversations will appear here." />
          )}
        </div>
      </section>
    </div>
  )
}

function Metric({ label, value, icon: Icon, hint }: { label: string; value: number; icon: React.ComponentType<{ className?: string }>; hint: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card/50 p-5 transition-colors hover:border-foreground/20">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <span className="flex size-8 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
          <Icon className="size-4" />
        </span>
      </div>
      <p className="mt-4 text-3xl font-semibold leading-none tracking-[-0.04em] tabular-nums">{value.toLocaleString()}</p>
      <p className="mt-2 text-[11px] text-muted-foreground">{hint}</p>
    </div>
  )
}

function QuickAction({ href, icon: Icon, title, description }: { href: string; icon: React.ComponentType<{ className?: string }>; title: string; description: string }) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3.5 rounded-2xl border border-border bg-card/30 p-4 transition-colors hover:border-foreground/20 hover:bg-card/60"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{title}</p>
        <p className="truncate text-xs text-muted-foreground">{description}</p>
      </div>
      <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
    </Link>
  )
}

function EmptyState({ icon: Icon, title, description }: { icon: React.ComponentType<{ className?: string }>; title: string; description: string }) {
  return <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center"><span className="flex size-10 items-center justify-center rounded-lg bg-secondary"><Icon className="size-4 text-muted-foreground" /></span><h3 className="mt-4 text-sm font-medium">{title}</h3><p className="mt-1.5 text-xs text-muted-foreground">{description}</p></div>
}
