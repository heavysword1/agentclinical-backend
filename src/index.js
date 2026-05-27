require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), override: true });
const express = require('express');
const cors = require('cors');
const { paymentMiddleware, x402ResourceServer } = require('@x402/express');
const { bazaarResourceServerExtension } = require('@x402/extensions');
const { ExactEvmScheme } = require('@x402/evm/exact/server');
const { HTTPFacilitatorClient } = require('@x402/core/server');

const trialsRouter = require('./routes/trials');
const studyRouter = require('./routes/study');
const statsRouter = require('./routes/stats');
const mcpRouter = require('./routes/mcp');

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3012;
const PAY_TO = process.env.PAY_TO_ADDRESS || '0x24FAcafEB49b4e3FACF0B3e69604A2F4640c9bf2';
const X402_NETWORK = process.env.X402_NETWORK || 'eip155:8453';
const FACILITATOR_URL = process.env.FACILITATOR_URL || 'https://x402.org/facilitator';

app.get('/openapi.json', (req, res) => res.sendFile(require('path').join(__dirname, 'openapi.json')));
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'agentclinical', port: PORT }));
app.get('/.well-known/oauth-protected-resource', (req, res) => {
  res.json({ resource: 'https://clinical.memoryapi.org/mcp', authorization_servers: [], bearer_methods_supported: [], resource_documentation: 'https://memoryapi.org' });
});
app.get('/.well-known/oauth-authorization-server', (req, res) => {
  res.status(404).json({ error: 'No OAuth required.' });
});

app.use('/mcp', mcpRouter);

try {
  const { createFacilitatorConfig } = require('@coinbase/x402');
  const rawConfig = createFacilitatorConfig(process.env.CDP_API_KEY_NAME, process.env.CDP_API_KEY_PRIVATE_KEY);
  const facilitatorClient = new HTTPFacilitatorClient({ url: rawConfig.url, createAuthHeaders: rawConfig.createAuthHeaders });
  const x402Server = new x402ResourceServer(facilitatorClient)
    .register(X402_NETWORK, new ExactEvmScheme())
    .registerExtension(bazaarResourceServerExtension);

  app.use(paymentMiddleware(
    {
      'GET /x402/clinical/trials': {
        accepts: [{ scheme: 'exact', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'ClinicalTrials.gov — search clinical trials by condition, intervention, sponsor, status, or phase.',
        extensions: { bazaar: { info: {
          description: 'Search clinical trials from ClinicalTrials.gov. Filter by condition (e.g. diabetes), intervention (e.g. metformin), sponsor, status (RECRUITING/COMPLETED), and phase.',
          input: { type: 'http', method: 'GET',
            queryParams: { condition: 'diabetes', status: 'RECRUITING', phase: 'PHASE3', limit: '10' },
            schema: { properties: {
              condition: { type: 'string', description: 'Disease or condition to search' },
              intervention: { type: 'string', description: 'Drug or intervention name' },
              sponsor: { type: 'string', description: 'Sponsor organization name' },
              status: { type: 'string', description: 'RECRUITING, COMPLETED, ACTIVE_NOT_RECRUITING, TERMINATED' },
              phase: { type: 'string', description: 'PHASE1, PHASE2, PHASE3, PHASE4' },
              limit: { type: 'string', description: 'Results count (max 20, default 10)' }
            }, required: [] }
          },
          output: { example: { success: true, total: 1240, count: 10, trials: [{ nct_id: 'NCT03232697', title: 'A Study of Semaglutide in Type 2 Diabetes', status: 'COMPLETED', phase: 'PHASE3', sponsor: 'Novo Nordisk' }] } }
        }}}
      },

      'GET /x402/clinical/study': {
        accepts: [{ scheme: 'exact', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'ClinicalTrials.gov — get full details of a specific trial by NCT ID including eligibility, outcomes, and locations.',
        extensions: { bazaar: { info: {
          description: 'Fetch full clinical trial details including brief/detailed description, eligibility criteria, primary and secondary outcomes, sponsor, collaborators, and trial locations.',
          input: { type: 'http', method: 'GET',
            queryParams: { nct_id: 'NCT03232697' },
            schema: { properties: {
              nct_id: { type: 'string', description: 'ClinicalTrials.gov NCT identifier (e.g. NCT03232697)' }
            }, required: ['nct_id'] }
          },
          output: { example: { success: true, nct_id: 'NCT03232697', title: { brief: 'SUSTAIN 6 — Semaglutide and Cardiovascular Outcomes' }, eligibility: { min_age: '18 Years', sex: 'ALL' }, primary_outcomes: [{ measure: 'Time to first MACE event', time_frame: '104 weeks' }] } }
        }}}
      },

      'GET /x402/clinical/stats': {
        accepts: [{ scheme: 'exact', price: '$0.005', network: X402_NETWORK, payTo: PAY_TO }],
        description: 'ClinicalTrials.gov — aggregate statistics for a condition: counts by status, phase, and top sponsors.',
        extensions: { bazaar: { info: {
          description: 'Clinical trial landscape statistics for any condition. Get total counts, breakdowns by status (recruiting/completed/active), phase distribution, and top sponsors. Answer questions like "How many Alzheimer\'s trials are recruiting right now?"',
          input: { type: 'http', method: 'GET',
            queryParams: { condition: 'alzheimer', group_by: 'status' },
            schema: { properties: {
              condition: { type: 'string', description: 'Disease or condition (required)' },
              group_by: { type: 'string', description: 'Grouping: status (default), phase, or sponsor' }
            }, required: ['condition'] }
          },
          output: { example: { success: true, condition: 'alzheimer', total_trials: 3200, highlighted: { recruiting: 450, completed: 1800 }, by_phase: [{ phase: 'PHASE3', count: 340 }], top_sponsors: [{ name: 'Eli Lilly', count: 45 }] } }
        }}}
      }
    },
    x402Server,
    { afterSettle: (req, res, next, s) => { const e = s?.extensionResponses; if (e) console.log('[CDP] EXTENSION-RESPONSES:', JSON.stringify(e)); next(); } },
    null, true
  ));

  console.log('✅ x402 payment middleware registered');
} catch (err) {
  console.warn('⚠️  x402 middleware skipped:', err.message);
}

app.use('/x402/clinical/trials', trialsRouter);
app.use('/x402/clinical/study', studyRouter);
app.use('/x402/clinical/stats', statsRouter);

app.listen(PORT, () => console.log(`AgentClinical running on port ${PORT}`));
