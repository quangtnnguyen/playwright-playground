import { defineCaseTests } from '@tests/cross-product/cr-cancellation/case-table'
import {
    rows,
    sections,
    suiteTags,
} from '@tests/cross-product/cr-cancellation/xr-5550-no-refund-data.cases'

defineCaseTests(sections, rows, suiteTags)
