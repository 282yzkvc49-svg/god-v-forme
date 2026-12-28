// Версия 3.0: файлы для пользователя и ChatGPT — схема, пример и инструкция, построенные по копии данных устройства
// (переход на 3.0 на 28.12.2026). Запуск: node --import tsx tools/v3/export-docs.ts
import { writeFileSync, mkdirSync } from 'node:fs';
import { PLAN_UPDATE_SCHEMA } from '../../src/domain/planSchema';
import { planUpdateExample } from '../../src/domain/planExample';
import { instructionsForChatGPT } from '../../src/domain/chatgptInstructions';
import { parsePlanUpdateV2 } from '../../src/domain/planUpdateV2';
import { validateSchema } from '../../src/domain/jsonSchema';
import { syncRuntime } from '../../src/domain/runtime';
import { v3Data } from '../../tests/v3helpers';

const TODAY = '2026-12-28';
const d = v3Data();
syncRuntime(d);
const ex = planUpdateExample(d, TODAY);
const schemaIssues = validateSchema(PLAN_UPDATE_SCHEMA, ex);
const parsed = parsePlanUpdateV2(JSON.stringify(ex), d, TODAY);
if (schemaIssues.length || !parsed.ok) throw new Error(`пример не проходит проверку: ${JSON.stringify(schemaIssues.length ? schemaIssues : (parsed as any).errors)}`);
mkdirSync('docs/v3', { recursive: true });
writeFileSync('docs/v3/plan_update_schema.json', JSON.stringify(PLAN_UPDATE_SCHEMA, null, 2) + '\n');
writeFileSync('docs/v3/plan_update_example.json', JSON.stringify(ex, null, 2) + '\n');
writeFileSync('examples/plan_update_example_v2.json', JSON.stringify(ex, null, 2) + '\n');
writeFileSync('docs/v3/instructions_for_chatgpt.md', instructionsForChatGPT(d, TODAY));
console.log('docs/v3: схема, пример (проверен: изменений', parsed.changes.length, '), инструкция');
