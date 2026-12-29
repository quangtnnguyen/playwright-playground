import { mergeTests } from '@playwright/test'
import { test as apiTest } from '@fixtures/api.fixture'
import { test as uiTest } from '@fixtures/ui.fixture'
import { test as flowTest } from '@fixtures/flow.fixture'

export const test = mergeTests(apiTest, uiTest, flowTest)
export { expect } from '@playwright/test'
export { disposeSurfaceContexts } from '@fixtures/api.fixture'
export { releaseScenarios } from '@fixtures/flow.fixture'
