import { registerSkills } from '../../host-adapter-contract.mjs';

export const REFERENCE_HOST_ADAPTER_ID = 'reference-host';

function logSkippedSkill(id, reason) {
  console.error(`[${REFERENCE_HOST_ADAPTER_ID}] skipped skill ${id}: ${reason}`);
}

export function createReferenceHostAdapter({ skillsRoot, onError = logSkippedSkill } = {}) {
  return {
    id: REFERENCE_HOST_ADAPTER_ID,

    async setup(host) {
      if (!host || typeof host.add !== 'function') {
        throw new TypeError('reference host adapter requires a host.add(entry) function');
      }
      return registerSkills({
        skillsRoot,
        register: (entry) => host.add({ ...entry }),
        onError,
      });
    },
  };
}
