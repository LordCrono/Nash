import { assertExecutable } from './gate.js';

let pass = 0, fail = 0;
const ok = (name, fn) => { try { fn(); pass++; console.log(`PASS ${name}`); } catch (e) { fail++; console.log(`FAIL ${name}: ${e.message}`); } };
const refuses = (name, tool) => ok(name, () => {
  let threw = false;
  try { assertExecutable(tool); } catch { threw = true; }
  if (!threw) throw new Error('não recusou');
});

ok('markitdown APPROVED executa', () => assertExecutable({ id: 'markitdown', status: 'APPROVED', version: '0.1.10' }));
ok('duckdb APPROVED executa', () => assertExecutable({ id: 'duckdb', status: 'APPROVED', version: '2.0.1' }));
ok('librosa APPROVED executa', () => assertExecutable({ id: 'librosa', status: 'APPROVED', version: '1.0.1' }));
ok('faster-whisper APPROVED executa', () => assertExecutable({ id: 'faster-whisper', status: 'APPROVED', version: '1.2.1' }));
refuses('demucs BLOCKED recusado', { id: 'demucs', status: 'AUDITED' });
refuses('ferramenta DISCOVERED recusada', { id: 'alguma-descoberta', status: 'DISCOVERED' });
refuses('ferramenta AUDITED não aprovada recusada', { id: 'outra', status: 'AUDITED' });
refuses('versão não validada recusada', { id: 'duckdb', status: 'APPROVED', version: '9.9.9' });
refuses('sem id recusada', { status: 'APPROVED' });

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
