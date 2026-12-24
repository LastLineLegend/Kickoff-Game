// This computer's address on the home network: what another device has to open to join a game that runs here.
// A computer can have several: Windows adds pretend network cards for virtual machines, and a VPN adds one too. Those lead nowhere for the
// other devices at home, so the card that really carries this computer's traffic comes first.

import { createSocket } from 'node:dgram';
import { networkInterfaces } from 'node:os';

type Cards = Record<string, { address: string; family: string | number; internal: boolean }[] | undefined>;
const HOME = /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./;
const PRETEND = /vethernet|virtual|vmware|vbox|wsl|docker|hyper-v|loopback|tailscale|zerotier|hamachi|radmin|vpn|wireguard|nordlynx|^(utun|tun|tap|bridge|br-|veth|virbr|vmnet|vnic|wg)/i;

// Every home address, the most likely one first. `used`: the address this computer talks to the internet from.
export function homeAddresses(cards: Cards, used: string | null): string[] {
  const all: { address: string; score: number }[] = [];
  for (const [name, list] of Object.entries(cards)) for (const a of list ?? []) {
    if ((a.family !== 'IPv4' && a.family !== 4) || a.internal || !HOME.test(a.address)) continue;
    all.push({ address: a.address, score: (PRETEND.test(name) ? 0 : 4) + (a.address === used ? 2 : 0) + (a.address.startsWith('192.168.') ? 1 : 0) });
  }
  return all.sort((a, b) => b.score - a.score).map((a) => a.address);
}

// Asks the system which address it would use to reach the internet. Nothing is sent.
function usedAddress(): Promise<string | null> {
  return new Promise((resolve) => {
    const s = createSocket('udp4');
    const done = (a: string | null): void => { clearTimeout(late); try { s.close(); } catch { /* closed already */ } resolve(a); };
    const late = setTimeout(() => done(null), 1000);
    s.on('error', () => done(null));
    try { s.connect(53, '1.1.1.1', () => { let a: string | null = null; try { a = s.address().address; } catch { /* no network */ } done(a); }); } catch { done(null); }
  });
}

export const findHome = async (): Promise<string[]> => homeAddresses(networkInterfaces() as Cards, await usedAddress());
