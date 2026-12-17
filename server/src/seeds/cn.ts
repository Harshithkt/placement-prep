import type { TrackSeed, SeedItem } from './types.js';

const b = (title: string): SeedItem => ({ title, difficulty: 'basic' });
const c = (title: string): SeedItem => ({ title, difficulty: 'core' });
const p = (title: string): SeedItem => ({ title, difficulty: 'pro' });

export const cn: TrackSeed = {
  track: {
    key: 'cn',
    name: 'Computer Networks Interview Prep',
    subtitle: 'Interview question bank · 50 questions',
    kind: 'theory',
    group: 'CS Fundamentals',
    icon: 'Network',
    accent: 'text-cyan-400',
    order: 6,
    sourceUrl: null,
    description:
      'Commonly asked computer networks interview questions: OSI/TCP-IP, TCP and UDP, IP and routing, HTTP/DNS/DHCP, link layer, TLS and more.',
  },
  itemKind: 'theory-question',
  topics: [
    {
      name: 'Network Models (OSI, TCP/IP)',
      items: [
        b('Explain the OSI model and its 7 layers'),
        b('OSI model vs TCP/IP model'),
        b('What are network topologies? Compare bus, star, ring and mesh'),
        b('LAN vs MAN vs WAN'),
        c('Which devices work at which layer (hub, switch, router, gateway)?'),
        c('What is encapsulation and decapsulation across layers (segment, packet, frame)?'),
      ],
    },
    {
      name: 'Transport Layer (TCP/UDP)',
      items: [
        b('TCP vs UDP with use cases'),
        b('What is a port number? Name some well-known ports'),
        c('TCP 3-way handshake and why 3, not 2'),
        c('TCP connection termination (4-way handshake) and TIME_WAIT'),
        c('Flow control vs congestion control'),
        c('Sliding window protocol: Go-Back-N vs Selective Repeat'),
        p('How does TCP ensure reliable delivery (sequence numbers, ACKs, retransmission timers)?'),
        p('TCP congestion control: slow start to fast recovery'),
      ],
    },
    {
      name: 'Network Layer & IP',
      items: [
        b('IPv4 vs IPv6'),
        b('What is an IP address? Explain the classes of IPv4 addresses'),
        b('Public vs private IP addresses'),
        c('What is subnetting? Explain subnet mask and CIDR'),
        c('What is ICMP? How do ping and traceroute work?'),
        c('Unicast vs broadcast vs multicast vs anycast'),
        p('IP fragmentation and MTU'),
      ],
    },
    {
      name: 'Routing',
      items: [
        b('Router vs switch'),
        c('Static routing vs dynamic routing'),
        c('Distance vector vs link state routing (RIP vs OSPF)'),
        p('What is BGP and how does routing work at internet scale?'),
        p('What is the count-to-infinity problem and how is it mitigated?'),
      ],
    },
    {
      name: 'Application Layer Protocols (HTTP, DNS, DHCP, SMTP, FTP)',
      items: [
        b('DHCP DORA process'),
        b('HTTP vs HTTPS'),
        b('What are HTTP methods? GET vs POST'),
        b('What are the common HTTP status codes?'),
        c('What happens when you type a URL in the browser?'),
        c('DNS resolution steps'),
        c('HTTP 1.1 vs 2 vs 3'),
        c('SMTP vs POP3 vs IMAP'),
        p('Why does FTP use separate control and data connections? Active vs passive mode'),
      ],
    },
    {
      name: 'Link Layer & ARP',
      items: [
        b('What is a MAC address? MAC address vs IP address'),
        c('ARP working'),
        c('CSMA/CD vs CSMA/CA'),
        c('What is a VLAN?'),
        p('Error detection: parity, checksum and CRC'),
      ],
    },
    {
      name: 'Security (TLS)',
      items: [
        b('Symmetric vs asymmetric encryption'),
        b('What is a firewall?'),
        c('TLS handshake basics'),
        c('What are digital certificates and how does a CA establish trust?'),
        p('Common network attacks (DDoS, MITM, DNS spoofing) and their mitigations'),
      ],
    },
    {
      name: 'Misc (NAT, WebSocket, QoS)',
      items: [
        b('What is NAT and why is it used?'),
        b('What is a proxy server? Forward proxy vs reverse proxy'),
        c('WebSocket vs HTTP long polling'),
        c('What is a CDN and how does it reduce latency?'),
        p('What is QoS and how are traffic shaping and policing done?'),
      ],
    },
  ],
};
