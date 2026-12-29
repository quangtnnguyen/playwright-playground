import { defineCaseTests } from '@tests/cross-product/cr-cancellation/case-table'
import {
    rows,
    sections,
    suiteTags,
} from '@tests/cross-product/cr-cancellation/xr-5439-optional-fields.cases'

defineCaseTests(sections, rows, suiteTags)
