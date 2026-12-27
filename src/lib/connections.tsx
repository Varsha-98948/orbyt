import { Blocks, Globe, Hash, MessageCircle, Split, Workflow, Zap, type LucideIcon } from 'lucide-react'
import type { ConnectionKind } from './types'

interface Site { name: string; about: string; icon: LucideIcon; hint: string; steps: string[] }

/** What each website does with a message, and where it hides the address that takes one. */
export const SITES: Record<ConnectionKind, Site> = {
  discord: {
    name: 'Discord', about: 'Post in a channel of your server', icon: MessageCircle, hint: 'https://discord.com/api/webhooks/…',
    steps: ['In Discord, point at the channel and press its cog.', 'Open Integrations, then Webhooks, then New Webhook.', 'Press Copy Webhook URL and paste it here.'],
  },
  slack: {
    name: 'Slack', about: 'Post in a channel or to yourself', icon: Hash, hint: 'https://hooks.slack.com/services/…',
    steps: ['At api.slack.com/apps, create an app for your workspace.', 'Turn on Incoming Webhooks and press Add New Webhook.', 'Choose a channel, copy the Webhook URL and paste it here.'],
  },
  zapier: {
    name: 'Zapier', about: 'Reach Gmail, Sheets, Notion and thousands more', icon: Zap, hint: 'https://hooks.zapier.com/hooks/catch/…',
    steps: ['In Zapier, create a Zap that starts with Webhooks by Zapier, Catch Hook. Zapier may ask for a paid plan.', 'Copy the webhook URL and paste it here.', 'Send a test from Orbyt, then add what Zapier should do with it.'],
  },
  make: {
    name: 'Make', about: 'Build a scenario from any message', icon: Blocks, hint: 'https://hook.eu2.make.com/…',
    steps: ['In Make, create a scenario that starts with Webhooks, Custom webhook.', 'Press Add, then Copy address to clipboard.', 'Paste it here and send a test, so Make learns what arrives.'],
  },
  ifttt: {
    name: 'IFTTT', about: 'Lights, phones, watches and other devices', icon: Split, hint: 'https://maker.ifttt.com/trigger/orbyt/with/key/…',
    steps: ['In IFTTT, create an applet that starts with Webhooks, Receive a web request. IFTTT may ask for a paid plan.', 'Call the event “orbyt”.', 'Open Webhooks, Documentation, and copy the address with your key. The message arrives as Value1.'],
  },
  n8n: {
    name: 'n8n', about: 'Your own workflows', icon: Workflow, hint: 'https://…/webhook/…',
    steps: ['Start a workflow with a Webhook node and set its method to POST.', 'Copy the Production URL and paste it here.', 'Activate the workflow in n8n.'],
  },
  custom: {
    name: 'Another website', about: 'Anything that accepts a POST request', icon: Globe, hint: 'https://…',
    steps: ['Find the website’s webhook address. It has to start with https.', 'Orbyt sends it JSON with text, recipe, mode and date.'],
  },
}
