const express = require('express');
const axios = require('axios');
const router = express.Router();

const CT_BASE = 'https://clinicaltrials.gov/api/v2';

const TOOLS = [
  {
    name: 'search_trials',
    description: 'Search clinical trials on ClinicalTrials.gov by condition, intervention, sponsor, status, or phase. Returns trial IDs, titles, status, phases, conditions, interventions, enrollment, and locations count.',
    inputSchema: {
      type: 'object',
      properties: {
        condition: { type: 'string', description: 'Disease or condition (e.g. "diabetes", "breast cancer", "alzheimer")' },
        intervention: { type: 'string', description: 'Drug, device, or intervention (e.g. "metformin", "pembrolizumab")' },
        sponsor: { type: 'string', description: 'Sponsor name (e.g. "Pfizer", "NIH", "Mayo Clinic")' },
        status: { type: 'string', description: 'Trial status: RECRUITING, COMPLETED, ACTIVE_NOT_RECRUITING, NOT_YET_RECRUITING, TERMINATED' },
        phase: { type: 'string', description: 'Trial phase: PHASE1, PHASE2, PHASE3, PHASE4' },
        limit: { type: 'number', description: 'Number of results (max 20)', default: 10 }
      }
    }
  },
  {
    name: 'get_trial_details',
    description: 'Get full details of a specific clinical trial by NCT ID. Returns title, summary, description, eligibility criteria, primary/secondary outcomes, sponsor, collaborators, locations, and results summary if available.',
    inputSchema: {
      type: 'object',
      properties: {
        nct_id: { type: 'string', description: 'ClinicalTrials.gov NCT ID (e.g. "NCT03232697")' }
      },
      required: ['nct_id']
    }
  },
  {
    name: 'get_trial_stats',
    description: 'Get clinical trial statistics and trends for a condition. Returns counts by status (recruiting, completed, etc.), by phase, and top sponsors. Useful for: "How many Alzheimer\'s trials are recruiting right now?"',
    inputSchema: {
      type: 'object',
      properties: {
        condition: { type: 'string', description: 'Disease or condition to analyze (e.g. "alzheimer", "lung cancer", "covid")' },
        group_by: { type: 'string', description: 'Grouping dimension: status (default), phase, or sponsor', default: 'status' }
      },
      required: ['condition']
    }
  }
];

async function executeTool(name, args) {
  switch (name) {
    case 'search_trials': {
      const { condition, intervention, sponsor, status, phase, limit = 10 } = args;
      const pageSize = Math.min(parseInt(limit) || 10, 20);
      const params = { pageSize, format: 'json' };
      if (condition) params['query.term'] = condition;
      if (intervention) params['query.intr'] = intervention;
      if (sponsor) params['query.spons'] = sponsor;
      if (status) params['filter.overallStatus'] = status.toUpperCase();
      if (phase) params['filter.phase'] = phase.toUpperCase();

      const { data } = await axios.get(`${CT_BASE}/studies`, { params, timeout: 15000 });
      const studies = data.studies || [];

      const trials = studies.map(study => {
        const proto = study.protocolSection || {};
        const id = proto.identificationModule || {};
        const statusMod = proto.statusModule || {};
        const design = proto.designModule || {};
        const conds = proto.conditionsModule || {};
        const arms = proto.armsInterventionsModule || {};
        const sp = proto.sponsorCollaboratorsModule || {};
        const contacts = proto.contactsLocationsModule || {};

        const nct_id = id.nctId;
        return {
          nct_id,
          title: id.briefTitle || id.officialTitle,
          status: statusMod.overallStatus,
          phase: (design.phases || []).join(', ') || null,
          conditions: conds.conditions || [],
          interventions: (arms.interventions || []).map(i => i.name).filter(Boolean),
          sponsor: (sp.leadSponsor || {}).name,
          start_date: (statusMod.startDateStruct || {}).date,
          completion_date: (statusMod.completionDateStruct || {}).date,
          enrollment: (design.enrollmentInfo || {}).count,
          locations_count: (contacts.locations || []).length,
          url: nct_id ? `https://clinicaltrials.gov/study/${nct_id}` : null
        };
      });

      return {
        success: true,
        total: data.totalCount || trials.length,
        count: trials.length,
        filters_applied: { condition, intervention, sponsor, status, phase, limit: pageSize },
        trials,
        source: 'ClinicalTrials.gov'
      };
    }

    case 'get_trial_details': {
      const { nct_id } = args;
      if (!nct_id) throw new Error('nct_id is required');
      const { data } = await axios.get(`${CT_BASE}/studies/${nct_id.toUpperCase()}`, {
        params: { format: 'json' },
        timeout: 15000
      });

      const proto = data.protocolSection || {};
      const results = data.resultsSection || {};
      const id = proto.identificationModule || {};
      const status = proto.statusModule || {};
      const desc = proto.descriptionModule || {};
      const conditions = proto.conditionsModule || {};
      const design = proto.designModule || {};
      const eligibility = proto.eligibilityModule || {};
      const outcomes = proto.outcomesModule || {};
      const sponsor = proto.sponsorCollaboratorsModule || {};
      const contacts = proto.contactsLocationsModule || {};

      let resultsSummary = null;
      if (results && Object.keys(results).length > 0) {
        const outcomeResults = results.outcomeMeasuresModule || {};
        const baselineResults = results.baselineCharacteristicsModule || {};
        resultsSummary = {
          has_results: true,
          participant_flow: results.participantFlowModule ? 'Available' : null,
          outcome_measures_count: (outcomeResults.outcomeMeasures || []).length,
          baseline_population: (baselineResults.populationDescription || null)
        };
      }

      return {
        success: true,
        nct_id: id.nctId,
        title: { brief: id.briefTitle, official: id.officialTitle },
        status: {
          overall: status.overallStatus,
          start_date: (status.startDateStruct || {}).date,
          completion_date: (status.completionDateStruct || {}).date
        },
        brief_summary: (desc.briefSummary || '').trim(),
        detailed_description: (desc.detailedDescription || '').trim(),
        conditions: conditions.conditions || [],
        design: { phases: design.phases || [], study_type: design.studyType, enrollment: (design.enrollmentInfo || {}).count },
        eligibility: {
          criteria: (eligibility.eligibilityCriteria || '').trim(),
          sex: eligibility.sex,
          min_age: eligibility.minimumAge,
          max_age: eligibility.maximumAge
        },
        primary_outcomes: (outcomes.primaryOutcomes || []).map(o => ({ measure: o.measure, time_frame: o.timeFrame })),
        secondary_outcomes: (outcomes.secondaryOutcomes || []).slice(0, 5).map(o => ({ measure: o.measure, time_frame: o.timeFrame })),
        sponsor: {
          lead: (sponsor.leadSponsor || {}).name,
          collaborators: (sponsor.collaborators || []).map(c => c.name)
        },
        locations: (contacts.locations || []).slice(0, 5).map(loc => ({
          facility: loc.facility, city: loc.city, state: loc.state, country: loc.country
        })),
        results_summary: resultsSummary,
        url: `https://clinicaltrials.gov/study/${id.nctId}`,
        source: 'ClinicalTrials.gov'
      };
    }

    case 'get_trial_stats': {
      const { condition, group_by = 'status' } = args;
      if (!condition) throw new Error('condition is required');
      const { data } = await axios.get(`${CT_BASE}/studies`, {
        params: { 'query.term': condition, pageSize: 1000, format: 'json' },
        timeout: 30000
      });

      const studies = data.studies || [];
      const byStatus = {}, byPhase = {}, bySponsor = {};

      for (const study of studies) {
        const proto = study.protocolSection || {};
        const statusMod = proto.statusModule || {};
        const designMod = proto.designModule || {};
        const sponsorMod = proto.sponsorCollaboratorsModule || {};
        const overallStatus = statusMod.overallStatus || 'UNKNOWN';
        const phases = designMod.phases || ['N/A'];
        const leadSponsor = (sponsorMod.leadSponsor || {}).name || 'Unknown';
        byStatus[overallStatus] = (byStatus[overallStatus] || 0) + 1;
        for (const p of phases) { byPhase[p] = (byPhase[p] || 0) + 1; }
        bySponsor[leadSponsor] = (bySponsor[leadSponsor] || 0) + 1;
      }

      return {
        success: true,
        condition,
        total_trials: data.totalCount || studies.length,
        sample_size: studies.length,
        by_status: Object.entries(byStatus).sort(([,a],[,b]) => b-a).map(([status,count]) => ({ status, count })),
        by_phase: Object.entries(byPhase).sort(([,a],[,b]) => b-a).map(([phase,count]) => ({ phase, count })),
        top_sponsors: Object.entries(bySponsor).sort(([,a],[,b]) => b-a).slice(0,10).map(([name,count]) => ({ name, count })),
        highlighted: { recruiting: byStatus['RECRUITING'] || 0, completed: byStatus['COMPLETED'] || 0, active_not_recruiting: byStatus['ACTIVE_NOT_RECRUITING'] || 0 },
        source: 'ClinicalTrials.gov'
      };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

router.get('/', (req, res) => {
  res.json({ name: 'AgentClinical', version: '1.0.0', transport: 'http', protocol: 'mcp', tools: TOOLS.map(t => t.name) });
});

router.post('/', async (req, res) => {
  const { method, params, id } = req.body;
  try {
    let result;
    switch (method) {
      case 'initialize':
        result = { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'AgentClinical', version: '1.0.0' } };
        break;
      case 'tools/list':
        result = { tools: TOOLS };
        break;
      case 'tools/call': {
        const { name, arguments: args = {} } = params;
        const toolResult = await executeTool(name, args);
        result = { content: [{ type: 'text', text: JSON.stringify(toolResult, null, 2) }] };
        break;
      }
      default:
        return res.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
    }
    res.json({ jsonrpc: '2.0', id, result });
  } catch (err) {
    res.json({ jsonrpc: '2.0', id, error: { code: -32000, message: err.message } });
  }
});

module.exports = router;
