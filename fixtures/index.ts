import { mergeTests } from '@playwright/test'
import { test as apiTest } from './api.fixture'
import { test as uiTest } from './ui.fixture'
import { test as flowTest } from './flow.fixture'

export const test = mergeTests(apiTest, uiTest, flowTest)
export { expect } from '@playwright/test'
export { disposeSurfaceContexts } from './api.fixture'
export { releaseScenarios } from './flow.fixture'
