"use client"

import { useEffect, useState } from "react"
import { CheckCircle2, Loader2, RefreshCw, ScrollText, XCircle } from "lucide-react"
import { useInstagramSession } from "@/hooks/use-instagram-session"

interface TriggerLog {
  id: string
  username: string
  commentText: string
  automationName: string | null
  triggerType: string | null
  triggerValue: string | null
  matched: boolean
  isFollower: boolean | null
  actionTaken: string
  createdAt: string
}

export default function TriggerLogsPage() {
  const { userId, isLoading: sessionLoading } = useInstagramSession()
  const [logs, setLogs] = useState<TriggerLog[]>([])
  const [loading, setLoading] = useState(true)

  const loadLogs = async (uid: string) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/dashboard/logs?userId=${uid}`)
      const data = await res.json()
      if (res.ok && Array.isArray(data.logs)) setLogs(data.logs)
    } catch (err) {
      console.error("Failed to fetch trigger logs", err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (sessionLoading) return
    if (!userId) {
      setLoading(false)
      return
    }
    loadLogs(userId)
  }, [userId, sessionLoading])

  if (sessionLoading || loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-5 py-8 sm:px-8 sm:py-10 lg:px-12">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs text-muted-foreground">Monitoring</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Trigger Logs</h1>
          <p className="mt-1 text-xs text-muted-foreground">Every comment webhook evaluated by Aura Farming Automation.</p>
        </div>
        {userId && (
          <button
            onClick={() => loadLogs(userId)}
            className="inline-flex h-9 w-fit items-center gap-2 rounded-full border border-border bg-card px-4 text-xs font-medium transition-colors hover:bg-secondary"
          >
            <RefreshCw className="size-3.5" />
            Refresh
          </button>
        )}
      </header>

      <div className="overflow-hidden rounded-2xl border border-border bg-card/40">
        {logs.length === 0 ? (
          <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center">
            <span className="flex size-10 items-center justify-center rounded-lg bg-secondary">
              <ScrollText className="size-4 text-muted-foreground" />
            </span>
            <h3 className="mt-4 text-sm font-medium">No trigger logs yet</h3>
            <p className="mt-1.5 text-xs text-muted-foreground">New Instagram comments will appear here with match &amp; delivery details.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-secondary/40 text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Comment</th>
                  <th className="px-4 py-3 font-medium">Automation</th>
                  <th className="px-4 py-3 font-medium">Match</th>
                  <th className="px-4 py-3 font-medium">Follower</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                  <th className="px-4 py-3 font-medium">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-secondary/20">
                    <td className="px-4 py-3 font-medium">@{log.username}</td>
                    <td className="max-w-xs truncate px-4 py-3 text-muted-foreground">{log.commentText}</td>
                    <td className="px-4 py-3">{log.automationName || "—"}</td>
                    <td className="px-4 py-3">
                      {log.matched ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                          <CheckCircle2 className="size-3" /> Matched
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-zinc-500/10 px-2 py-0.5 text-[11px] font-medium text-zinc-400">
                          <XCircle className="size-3" /> Ignored
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {log.isFollower === null ? "—" : log.isFollower ? "Yes" : "No"}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground">{log.actionTaken}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {new Date(log.createdAt).toLocaleString([], {
                        year: "numeric",
                        month: "numeric",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
