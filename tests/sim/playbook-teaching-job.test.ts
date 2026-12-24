// Playbook 6 (teaching assistant job, the professor rule): 15 simulated conversations.
import { TEACHING_JOB, TEACHING_JOB_TRAPS } from '../../testset/playbooks/teaching-job';
import { playbookSuite } from './b5-suite';

playbookSuite('teaching-job', TEACHING_JOB, TEACHING_JOB_TRAPS);
