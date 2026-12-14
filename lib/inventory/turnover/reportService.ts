import 'server-only';
import {loadTurnoverData} from './companyData';
import {loadTurnoverSettings} from './savedSettings';
import {createTurnoverReportService} from './reportServiceCore';

/** Call only after the mobile sales-feature and ADMIN authorization guards. */
export const loadMobileTurnoverReport=createTurnoverReportService({loadData:loadTurnoverData,loadSettings:loadTurnoverSettings});
