// The address other devices at home are told to open.   node tests/address.test.ts
import assert from 'node:assert/strict';
import { findHome, homeAddresses } from '../server/address.ts';
const v4 = (address: string, internal = false) => [{ address: 'fe80::1', family: 'IPv6', internal }, { address, family: 'IPv4', internal }];
const pc = { 'vEthernet (WSL)': v4('172.28.16.1'), 'VirtualBox Host-Only Network': v4('192.168.56.1'), 'Wi-Fi': v4('192.168.1.23'), 'Bluetooth': v4('169.254.9.9'), 'Loopback Pseudo-Interface 1': v4('127.0.0.1', true) };
assert.equal(homeAddresses(pc, '192.168.1.23')[0], '192.168.1.23');
assert.equal(homeAddresses(pc, null)[0], '192.168.1.23', 'also without internet');
assert.equal(homeAddresses({ NordLynx: v4('10.5.0.2'), Ethernet: v4('10.0.0.7') }, '10.5.0.2')[0], '10.0.0.7', 'a VPN is not the home network');
assert.equal(homeAddresses({ 'Ethernet 2': v4('192.168.56.1'), Ethernet: v4('10.0.0.7') }, '10.0.0.7')[0], '10.0.0.7', 'an unmarked virtual card');
assert.deepEqual(homeAddresses({ lo0: v4('127.0.0.1', true), en0: v4('100.70.1.2') }, null), [], 'no home network');
console.log('address ok; here:', await findHome());
