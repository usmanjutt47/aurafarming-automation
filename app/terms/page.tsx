export default function TermsPage() {
  return (
    <div className="max-w-2xl mx-auto py-12 px-4">
      <h1 className="text-3xl font-bold mb-6">Terms of Service</h1>
      <p className="text-sm text-muted-foreground mb-8">Last updated: December 2026</p>

      <section className="space-y-4">
        <p>
          Welcome to <strong>AuraFarming Automation</strong>. By accessing or using
          this service, you agree to be bound by these Terms of Service.
        </p>

        <h2 className="text-xl font-semibold mt-6">Service Description</h2>
        <p>
          AuraFarming Automation is an Instagram comment automation service
          built for <strong>@aurafarming.studio</strong>. When users comment on
          supported posts, the service can automatically send direct messages
          (DMs) and verify follow status before delivering automated responses.
        </p>

        <h2 className="text-xl font-semibold mt-6">Acceptable Use</h2>
        <ul className="list-disc pl-5 space-y-1">
          <li>You must comply with Meta and Instagram platform policies</li>
          <li>You must not use the service for spam, abuse, or unauthorized messaging</li>
          <li>You are responsible for the content of automated replies sent from your account</li>
        </ul>

        <h2 className="text-xl font-semibold mt-6">Data Storage &amp; Disconnection</h2>
        <p>
          Your Instagram access tokens, profile details, and automation data are
          stored securely in Supabase. You may disconnect your Instagram account
          at any time from the dashboard, which revokes active usage and removes
          stored tokens.
        </p>

        <h2 className="text-xl font-semibold mt-6">Contact</h2>
        <p>
          For any questions regarding these Terms of Service, please reach out
          via the app dashboard or email at flexhunt1@gmail.com.
        </p>
      </section>
    </div>
  )
}
