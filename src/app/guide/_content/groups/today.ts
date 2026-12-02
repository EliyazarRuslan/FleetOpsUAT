import type { GuideModule } from '../types';
import { accidents } from '../modules/accidents';
import { commandCenter } from '../modules/command-center';
import { myApprovals } from '../modules/my-approvals';
import { recoveries } from '../modules/recoveries';
import { workshop } from '../modules/workshop';

export const TODAY_MODULES: GuideModule[] = [commandCenter, recoveries, workshop, accidents, myApprovals];
