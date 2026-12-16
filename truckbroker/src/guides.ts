import type { Platform } from './platforms.ts';

export interface GuideStep {
  title: string;
  body: string;
  /** Steps stay UNVERIFIED until someone walks through them on the platform's current UI. */
  verified: boolean;
  copy?: string;
}

export interface Guide {
  platformId: string;
  heading: string;
  steps: GuideStep[];
  gmailFilter: string[];
  troubleshooting: { problem: string; fix: string }[];
}

export function guideFor(p: Platform, inbox: string): Guide {
  const sender = p.alertSender ?? new URL(p.website).hostname;
  const openLabel = p.launchers[0]?.label ?? `Open ${p.name}`;
  return {
    platformId: p.id,
    heading: `Link ${p.name} in 5 steps`,
    steps: [
      {
        title: `Sign in to ${p.name}`,
        body: `Create or sign in to your ${p.name} account on their site or app. Your TruckBroker.io Google or Apple login is separate and does not sign you in to ${p.name}.`,
        verified: true,
      },
      {
        title: `Tap "${openLabel}"`,
        body: 'Use the button on the tile. If their app is installed, your phone may open the app instead of the browser.',
        verified: true,
      },
      {
        title: 'Turn on load alerts',
        body: `Inside ${p.name}, turn on load alerts or email notifications for the lanes you run.`,
        verified: false,
      },
      {
        title: 'Forward alerts to your TruckBroker.io inbox',
        body: 'Copy your address below, then set up a Gmail filter (steps underneath) so alerts forward automatically.',
        verified: true,
        copy: inbox,
      },
      {
        title: 'Done',
        body: 'Tap "I set up forwarding". The dot turns amber while we wait, and green when the first load arrives.',
        verified: true,
      },
    ],
    gmailFilter: [
      'Gmail > Settings (gear) > See all settings > Forwarding and POP/IMAP > Add a forwarding address.',
      `Enter ${inbox}. Gmail sends a confirmation code there. We show that code on this tile within a minute; enter it in Gmail to verify.`,
      'Settings > Filters and Blocked Addresses > Create a new filter.',
      `From: ${sender}  then tap "Create filter".`,
      `Tick "Forward it to" and pick ${inbox}. Tap "Create filter".`,
    ],
    troubleshooting: [
      { problem: 'No loads arriving', fix: `Check that alerts are on in ${p.name} and that a recent alert email is in your inbox. Filters only forward new mail.` },
      { problem: 'Wrong sender', fix: `Open one alert email and copy the exact From address. Edit the filter so From matches it (currently ${sender}).` },
      { problem: 'Forwarding not verified', fix: 'Gmail will not forward until you enter its confirmation code. Re-send the code from Gmail forwarding settings; it appears on this tile.' },
      { problem: 'Reconnect', fix: 'Tap "Reset link" on this guide, then repeat steps 3 and 4.' },
    ],
  };
}
