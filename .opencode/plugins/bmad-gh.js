import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSkills, parseSkill, registerSkills } from '../../host-adapter-contract.mjs';

export { loadSkills, parseSkill };

const pluginDir = path.dirname(fileURLToPath(import.meta.url));
const skillsDir = path.resolve(pluginDir, '../../skills');

export default {
  id: 'bmad-gh',

  async setup(ctx) {
    await ctx.skill.transform((editor) => {
      registerSkills({
        skillsRoot: skillsDir,
        register: (entry) => editor.add({ ...entry }),
        onError: (id, reason) => console.error(`[bmad-gh] skipped skill ${id}: ${reason}`),
      });
    });
  },
};
