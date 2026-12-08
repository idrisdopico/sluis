import { readdirSync } from 'node:fs';

export const DOMAIN_DEPENDENCIES = {
  gate: [],
  task: ['gate'],
  review: ['task', 'gate'],
  workspace: ['task', 'gate', 'review'],
  status: ['task', 'gate', 'review'],
};

export const FLOW_SPECIFIC_TEXT =
  'flow:(plan|ticket|spec|start|finish)|[.]claude.flow';

const domains = Object.keys(DOMAIN_DEPENDENCIES);

function domainZones() {
  return domains.flatMap(domain =>
    domains
      .filter(other => other !== domain)
      .map(other => {
        const allowed = DOMAIN_DEPENDENCIES[domain].includes(other);
        return {
          target: `./src/domains/${domain}`,
          from: `./src/domains/${other}`,
          ...(allowed ? { except: ['./index.ts'] } : {}),
          message: allowed
            ? `Rule 1: import '${other}' only through its index.ts.`
            : `Rule 2: '${domain}' may not depend on '${other}'.`,
        };
      }),
  );
}

function publicFileZones() {
  return domains.map(domain => ({
    target: ['./src/cli', './src/adapters'],
    from: `./src/domains/${domain}`,
    except: ['./index.ts'],
    message: `Rule 1: import '${domain}' only through its index.ts.`,
  }));
}

function adapterZones(root) {
  const ports = readdirSync(new URL('./src/adapters', root), {
    withFileTypes: true,
  }).filter(entry => entry.isDirectory());

  return ports.flatMap(port => {
    const names = readdirSync(new URL(`./src/adapters/${port.name}`, root), {
      withFileTypes: true,
    }).filter(entry => entry.isDirectory());

    return names.flatMap(adapter => {
      const target = `./src/adapters/${port.name}/${adapter.name}`;
      return [
        {
          target,
          from: './src/ports',
          except: [`./${port.name}.ts`],
          message: 'Rule 4: an adapter imports only its own port.',
        },
        {
          target,
          from: './src/adapters',
          except: [`./${port.name}/${adapter.name}`],
          message: 'Rule 4: an adapter imports nothing from another adapter.',
        },
        {
          target,
          from: './src/domains',
          message: 'Rule 4: an adapter imports only its own port.',
        },
      ];
    });
  });
}

export function architectureZones(root) {
  return [
    ...domainZones(),
    ...publicFileZones(),
    {
      target: ['./src/domains', './src/ports'],
      from: './src/adapters',
      message: 'Rule 3: only src/cli wires an adapter to a port.',
    },
    {
      target: './src/ports',
      from: ['./src/domains', './src/cli'],
      message: 'Rule 3: a port depends on nothing else in src.',
    },
    {
      target: ['./src/domains', './src/ports', './src/adapters'],
      from: './src/cli',
      message: 'Rule 2: nothing depends on the command line.',
    },
    ...adapterZones(root),
  ];
}
