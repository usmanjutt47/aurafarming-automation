"use client"

import { useState, useEffect, useRef } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { toast } from "sonner"

export function useInstagramSession() {
    const [username, setUsername] = useState<string | null>(null)
    const [userId, setUserId] = useState<string | null>(null)
    const [profilePic, setProfilePic] = useState<string | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const exchangedCodeRef = useRef<string | null>(null)

    const searchParams = useSearchParams()
    const router = useRouter()

    useEffect(() => {
        const code = searchParams.get("code")

        const handleSession = async () => {
            // CASE A: New Login from Instagram
            if (code) {
                if (exchangedCodeRef.current === code) return
                exchangedCodeRef.current = code

                const controller = new AbortController()
                const timeoutId = setTimeout(() => controller.abort(), 15000)

                try {
                    const res = await fetch("/api/instagram/callback", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ code }),
                        signal: controller.signal,
                    })
                    const data = await res.json().catch(() => null)

                    if (res.ok && data?.success) {
                        localStorage.setItem("ig_user_id", data.userId)
                        localStorage.setItem("ig_username", data.username)
                        if (data.profilePic) localStorage.setItem("ig_profile_pic", data.profilePic)

                        setUserId(data.userId)
                        setUsername(data.username)
                        setProfilePic(data.profilePic || null)
                        setError(null)
                        router.replace("/dashboard")
                    } else {
                        const message = data?.error || `Login failed (HTTP ${res.status})`
                        setError(message)
                        toast.error(message)
                        router.replace("/dashboard")
                    }
                } catch (err) {
                    const message = err instanceof Error && err.name === "AbortError"
                        ? "Login request timed out. Please try again."
                        : (err instanceof Error ? err.message : "Login failed")
                    console.error("Login failed:", err)
                    setError(message)
                    toast.error(message)
                } finally {
                    clearTimeout(timeoutId)
                }
            }
            // CASE B: Restore Session from LocalStorage
            else {
                const savedId = localStorage.getItem("ig_user_id")
                const savedName = localStorage.getItem("ig_username")

                if (savedId && savedName) {
                    setUserId(savedId)
                    setUsername(savedName)
                    setProfilePic(localStorage.getItem("ig_profile_pic"))
                }
            }
            setIsLoading(false)
        }

        handleSession()
    }, [searchParams, router])

    const logout = async () => {
        try {
            const response = await fetch("/api/instagram/logout", { method: "POST" })
            if (!response.ok) throw new Error("Logout failed")
        } catch {
            toast.error("Could not sign out. Try again.")
            return
        }
        localStorage.removeItem("ig_user_id")
        localStorage.removeItem("ig_username")
        localStorage.removeItem("ig_profile_pic")
        setUsername(null)
        setUserId(null)
        setProfilePic(null)
        router.push("/")
    }

    return { userId, username, profilePic, isLoading, error, logout }
}
