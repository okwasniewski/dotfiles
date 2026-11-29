-- Migrated from ~/.config/tmux/tmux.conf (prefix ctrl+s)

rex.bind("ctrl+s>ctrl+s", "pane.send_key", { key = "ctrl+s" })
rex.bind("ctrl+s>r", "client.config.reload")

rex.bind("ctrl+s>shift+h", "pane.resize", { amount = 5, direction = "left" })
rex.bind("ctrl+s>shift+j", "pane.resize", { amount = 5, direction = "down" })
rex.bind("ctrl+s>shift+k", "pane.resize", { amount = 5, direction = "up" })
rex.bind("ctrl+s>shift+l", "pane.resize", { amount = 5, direction = "right" })

-- Rex has no repeat timer, so tmux `bind -r` keys also live in a mode
rex.mode("repeat", { exclusive = true })
rex.bind("ctrl+s>ctrl+r", "client.mode.enter", { name = "repeat" })
rex.bind("repeat/enter", "client.mode.exit")
rex.bind("repeat/escape", "client.mode.exit")
rex.bind("repeat/shift+h", "pane.resize", { amount = 5, direction = "left" })
rex.bind("repeat/shift+j", "pane.resize", { amount = 5, direction = "down" })
rex.bind("repeat/shift+k", "pane.resize", { amount = 5, direction = "up" })
rex.bind("repeat/shift+l", "pane.resize", { amount = 5, direction = "right" })

rex.bind("ctrl+s>c", "client.tab.new")
rex.bind("ctrl+s>shift+5", "pane.split", { direction = "right" })
rex.bind("ctrl+s>shift+'", "pane.split", { direction = "down" })
rex.bind("ctrl+s>h", "pane.split", { direction = "right" })
rex.bind("ctrl+s>v", "pane.split", { direction = "down" })

rex.bind("alt+l", "client.tab.next")
rex.bind("alt+h", "client.tab.previous")

rex.bind("ctrl+s>x", "pane.close")

-- Dev boxes on the tailnet, reached over SSH (MagicDNS names). The same
-- user@host opens a box's project in Zed.
local dev_boxes = {
  { label = "bigmac", ssh = "bigmac@bigmac" },
  { label = "devmac", ssh = "okwasniewski@devmac" },
}
for _, box in ipairs(dev_boxes) do
  rex.host({ label = box.label, endpoint = "ssh://" .. box.ssh })
end

local TERMINAL = "com.superlogical.terminal"

-- The foreground process's directory, because the terminal's own pwd is only
-- known when the shell reports it.
local function block_cwd(api, target)
  local p, err = api.block.call(TERMINAL, "process", target)
  if p == nil then error(err, 0) end
  local cwd = (p.foreground and p.foreground.cwd) or (p.child and p.child.cwd)
  if cwd == nil then error("the terminal's working directory is unknown", 0) end
  return cwd
end

local function zed(target)
  local r, err = rex.exec({ "zed", target }, { timeout = 10 })
  if r == nil then error(err, 0) end
  if not r.ok then error(r.stderr, 0) end
  return { opened = target }
end

rex.action({
  name = "open_in_zed",
  title = "Open in Zed",
  description = "Open the focused terminal's directory in Zed.",
  run = function(ctx)
    return zed(block_cwd(rex, { block_id = ctx.block_id }))
  end,
})

-- A key pressed in a dev box's session runs on that box, so its projects are
-- opened from here: pick one of its sessions and Zed connects over SSH.
rex.action({
  name = "open_remote_in_zed",
  title = "Open Dev Box Session in Zed",
  description = "Open the directory of a session on bigmac or devmac in Zed over SSH.",
  args = { host = "string?", session = "string?" },
  run = function(ctx, args)
    local found, items, problems = {}, {}, {}
    for _, box in ipairs(dev_boxes) do
      if args.host == nil or args.host == box.label then
        local ok, server = pcall(rex.server, box.label)
        local list, err
        if ok then list, err = server.call("session.list") else err = server end
        if list == nil then problems[#problems + 1] = box.label .. ": " .. tostring(err) end
        for _, s in ipairs(list and list.sessions or {}) do
          if args.session == nil or args.session == s.label then
            found[#found + 1] = { box = box, server = server, session = s }
            items[#items + 1] = {
              id = tostring(#found),
              title = s.label,
              subtitle = box.label,
              icon = "server",
            }
          end
        end
      end
    end
    if #found == 0 then
      error("no matching session on a dev box. " .. table.concat(problems, "; "), 0)
    end

    local choice = "1"
    if #found > 1 then
      choice = rex.ui.pick({ title = "Open in Zed", placeholder = "Filter sessions", items = items })
      if choice == nil then return end
    end
    local pick = found[tonumber(choice)]

    local sid = pick.session.session_id
    local attached, err = pick.server.session.attach({ session_id = sid })
    if attached == nil then error(err, 0) end
    local block_id
    for _, w in ipairs(attached.view.windows) do
      if w.window_id == attached.view.active_window_id then block_id = w.focused_block_id end
    end
    local ok, cwd = pcall(block_cwd, pick.server, { session_id = sid, block_id = block_id })
    pick.server.session.detach({ session_id = sid })
    if not ok then error(cwd, 0) end

    return zed("ssh://" .. pick.box.ssh .. cwd)
  end,
})

rex.bind("ctrl+s>e", "open_in_zed")
rex.bind("ctrl+s>shift+e", "open_remote_in_zed")
