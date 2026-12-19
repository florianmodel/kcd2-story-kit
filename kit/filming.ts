import { z } from 'zod';

// For one-off local shots on a disposable profile. Never injected into a project.
const framing = z.object({
  pitch: z.number().finite().min(-85).max(85),
  yaw: z.number().finite().min(-180).max(180).optional(),
  fov: z.number().finite().min(15).max(100),
}).strict();
export type Framing = z.infer<typeof framing>;

/** Degree inputs. The first-person controller adds pitch to the current view.
 *  A world yaw request can settle off target. Check the actual camera in game. */
export function frameShot(input: Framing): string {
  const { pitch, yaw, fov } = framing.parse(input);
  return `do
  if player and player.human and player.soul and not player.human:IsInDialog()
      and not player.soul:IsInCombatMode() then
    local view = System.GetViewCameraAngles()
    local turn = ${yaw === undefined ? 'player:GetWorldAngles().z' : 'math.rad(' + yaw + ')'}
    player:SetWorldAngles({x=math.rad(${pitch} - view.x), y=0, z=turn})
    System.SetCVar("cl_fov", ${fov})
  end
end`;
}
