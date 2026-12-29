import { defineCaseTests } from '@tests/cross-product/cr-cancellation/case-table'
import {
    rows,
    sections,
    suiteTags,
} from '@tests/cross-product/cr-cancellation/cr-cancellation.cases'

defineCaseTests(sections, rows, suiteTags)
