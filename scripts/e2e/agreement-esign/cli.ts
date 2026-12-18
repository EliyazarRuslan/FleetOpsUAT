/**
 * Agreement e-sign end-to-end kit. Run from the repo root:
 *   npm run e2e:agreement -- <command>
 * Commands: seed | fixtures | build | start | stop | journeys [1..6|all] | verify-pdf | report | cleanup | status
 * See AGENTS.md "Agreement e-sign end-to-end checks".
 */
import { BASE_URL, readState } from './env';

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  switch (cmd) {
    case 'seed': {
      const { seed } = await import('./seed');
      const s = await seed();
      console.log(`seeded office user #${s.office.id}, CCR ${s.ccr.id}, jobs ${Object.values(s.jobs).map(j => j.id).join(', ')}`);
      return;
    }
    case 'fixtures': {
      const { makeFixtures } = await import('./fixtures');
      console.log(await makeFixtures());
      return;
    }
    case 'build': (await import('./server')).build(); return;
    case 'start': await (await import('./server')).start(); return;
    case 'stop': (await import('./server')).stop(); return;
    case 'journeys': await (await import('./journeys')).runJourneys(rest.length ? rest : ['all']); return;
    case 'verify-pdf': await (await import('./verifyPdf')).verifySigned(rest[0] ?? 'A'); return;
    case 'report': await (await import('./cleanup')).report(); return;
    case 'cleanup': await (await import('./cleanup')).cleanup(); return;
    case 'status': {
      const s = readState();
      console.log({ base: BASE_URL, jobs: s.jobs, office: s.office.email, ccr: s.ccr.email });
      return;
    }
    default:
      console.log('usage: npm run e2e:agreement -- seed|fixtures|build|start|stop|journeys [n]|verify-pdf [job]|report|cleanup|status');
      process.exitCode = cmd ? 1 : 0;
  }
}

main().catch((error: unknown) => {
  console.error('[e2e-agr]', error instanceof Error ? error.message : error);
  process.exit(1);
});
