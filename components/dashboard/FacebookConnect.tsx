"use client"

import { useEffect, useState } from "react"
import { Facebook, Loader2, Link2, Unlink, CheckCircle2 } from "lucide-react"
import { toast } from "sonner"

interface FacebookPage {
  page_id: string
  page_name: string
  subscribed_fields: string
  created_at: string
}

/**
 * Facebook Page connection card for the dashboard settings page.
 * Mount it next to the Instagram connection card:
 *
 *   import { FacebookConnect } from "@/components/dashboard/FacebookConnect"
 *   ...
 *   <FacebookConnect />
 *
 * The connect flow opens /api/facebook/connect (Facebook Login dialog);
 * the callback stores the Page token and redirects back here with
 * ?facebook=connected (or ?facebook=error&reason=...).
 */
export function FacebookConnect() {
  const [pages, setPages] = useState<FacebookPage[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [disconnecting, setDisconnecting] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/facebook/status")
      .then((res) => res.json())
      .then((data) => setPages(Array.isArray(data.pages) ? data.pages : []))
      .catch(() => {})
      .finally(() => setIsLoading(false))
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const result = params.get("facebook")
    if (result === "connected") {
      toast.success(`Facebook Page connected: ${params.get("page") || "Page"}`)
    } else if (result === "error") {
      toast.error(`Facebook connect failed: ${params.get("reason") || "unknown error"}`)
    }
    if (result) {
      const url = new URL(window.location.href)
      url.searchParams.delete("facebook")
      url.searchParams.delete("page")
      url.searchParams.delete("reason")
      window.history.replaceState({}, "", url.toString())
    }
  }, [])

  const handleDisconnect = async (pageId: string) => {
    setDisconnecting(pageId)
    try {
      const res = await fetch(`/api/facebook/status?page_id=${encodeURIComponent(pageId)}`, { method: "DELETE" })
      if (!res.ok) throw new Error((await res.json()).error || "Could not disconnect")
      setPages((prev) => prev.filter((p) => p.page_id !== pageId))
      toast.success("Facebook Page disconnected")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not disconnect")
    } finally {
      setDisconnecting(null)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Checking Facebook connection…
      </div>
    )
  }

  if (!pages.length) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border p-4">
        <div className="flex items-center gap-2 font-medium">
          <Facebook className="size-4" /> Facebook Page
        </div>
        <p className="text-sm text-muted-foreground">
          Connect a Facebook Page to run the same comment-to-DM automations there. Commenters get a private reply in
          Messenger; the follow gate is honor-system on Facebook — Meta offers no API to verify a Page follow.
        </p>
        <a
          href="/api/facebook/connect"
          className="inline-flex w-fit items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
        >
          <Link2 className="size-4" /> Connect Facebook Page
        </a>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border p-4">
      <div className="flex items-center gap-2 font-medium">
        <Facebook className="size-4" /> Facebook Page
      </div>
      {pages.map((page) => (
        <div key={page.page_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-green-500" />
            {page.page_name}
            <span className="text-muted-foreground">· webhook: {page.subscribed_fields}</span>
          </span>
          <button
            type="button"
            onClick={() => handleDisconnect(page.page_id)}
            disabled={disconnecting === page.page_id}
            className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs"
          >
            {disconnecting === page.page_id ? <Loader2 className="size-3 animate-spin" /> : <Unlink className="size-3" />}
            Disconnect
          </button>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        Facebook automations live under Auto replies — switch the channel to Facebook. One private reply per comment,
        within 7 days of the comment.
      </p>
    </div>
  )
}
