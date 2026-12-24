// Playbook 8 (arrival day, friends on a shared link): 15 simulated conversations.
import { ARRIVAL, ARRIVAL_TRAPS } from '../../testset/playbooks/arrival';
import { playbookSuite } from './b5-suite';

playbookSuite('arrival', ARRIVAL, ARRIVAL_TRAPS);
