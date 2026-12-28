import { defineCaseTests } from '@tests/cross-product/cr-cancellation/case-table'
import {
    rows,
    sections,
    suiteTags,
} from '@tests/cross-product/cr-cancellation/xr-5490-dealer-payee.cases'

defineCaseTests(sections, rows, suiteTags)
