// Playbook 4: phone (SIM, eSIM or roaming). See playbook-suite-office.ts for what is checked.
import { PHONE_CONVERSATIONS } from '../../testset/playbooks/phone';
import { playbookSuite } from './playbook-suite-office';

playbookSuite('phone', PHONE_CONVERSATIONS);
