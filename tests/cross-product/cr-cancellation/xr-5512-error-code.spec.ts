import { defineCaseTests } from '@tests/cross-product/cr-cancellation/case-table'
import {
    rows,
    sections,
    suiteTags,
} from '@tests/cross-product/cr-cancellation/xr-5512-error-code.cases'

defineCaseTests(sections, rows, suiteTags)
