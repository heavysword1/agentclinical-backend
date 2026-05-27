const express = require('express');
const axios = require('axios');
const NodeCache = require('node-cache');
const router = express.Router();

const cache = new NodeCache({ stdTTL: 3600 });
const CT_BASE = 'https://clinicaltrials.gov/api/v2';

router.get('/', async (req, res) => {
  const { nct_id } = req.query;
  if (!nct_id) return res.status(400).json({ success: false, error: 'nct_id is required (e.g. NCT03232697)' });

  const cacheKey = `study:${nct_id.toUpperCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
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

    // Locations: first 5
    const locations = (contacts.locations || []).slice(0, 5).map(loc => ({
      facility: loc.facility,
      city: loc.city,
      state: loc.state,
      country: loc.country,
      status: loc.status
    }));

    // Results summary if available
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

    const trial = {
      success: true,
      nct_id: id.nctId,
      title: {
        brief: id.briefTitle,
        official: id.officialTitle
      },
      status: {
        overall: status.overallStatus,
        verification_date: status.statusVerifiedDate,
        start_date: (status.startDateStruct || {}).date,
        completion_date: (status.completionDateStruct || {}).date,
        primary_completion_date: (status.primaryCompletionDateStruct || {}).date
      },
      brief_summary: (desc.briefSummary || '').trim(),
      detailed_description: (desc.detailedDescription || '').trim(),
      conditions: conditions.conditions || [],
      keywords: conditions.keywords || [],
      design: {
        phases: design.phases || [],
        study_type: design.studyType,
        enrollment: (design.enrollmentInfo || {}).count,
        enrollment_type: (design.enrollmentInfo || {}).type
      },
      eligibility: {
        criteria: (eligibility.eligibilityCriteria || '').trim(),
        healthy_volunteers: eligibility.healthyVolunteers,
        sex: eligibility.sex,
        min_age: eligibility.minimumAge,
        max_age: eligibility.maximumAge,
        std_ages: eligibility.stdAges || []
      },
      primary_outcomes: (outcomes.primaryOutcomes || []).map(o => ({
        measure: o.measure,
        description: o.description,
        time_frame: o.timeFrame
      })),
      secondary_outcomes: (outcomes.secondaryOutcomes || []).map(o => ({
        measure: o.measure,
        description: o.description,
        time_frame: o.timeFrame
      })),
      sponsor: {
        lead: (sponsor.leadSponsor || {}).name,
        lead_class: (sponsor.leadSponsor || {}).class,
        collaborators: (sponsor.collaborators || []).map(c => ({ name: c.name, class: c.class }))
      },
      locations,
      results_summary: resultsSummary,
      url: `https://clinicaltrials.gov/study/${id.nctId}`,
      source: 'ClinicalTrials.gov'
    };

    cache.set(cacheKey, trial);
    res.json(trial);
  } catch (err) {
    if (err.response?.status === 404) {
      return res.status(404).json({ success: false, error: `Trial ${nct_id} not found` });
    }
    const msg = err.response?.data || err.message;
    res.status(500).json({ success: false, error: String(msg) });
  }
});

module.exports = router;
