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
  { label = "bigmac", user = "bigmac", host = "bigmac" },
  { label = "devmac", user = "okwasniewski", host = "devmac" },
}
for _, box in ipairs(dev_boxes) do
  rex.host({ label = box.label, endpoint = "ssh://" .. box.user .. "@" .. box.host })
end

local function must(result, err)
  if result == nil then error(err, 0) end
  return result
end

-- When the app runs an action for a session on another server, rex.call and
-- rex.block.call reach that server, and it is one of rex.servers(). Rex does not
-- say which box that is, so it is found by the account its server runs as:
-- every dev box needs its own user.
local function session_box()
  local host_id = must(rex.call("server.status")).host_id
  for _, name in ipairs(rex.servers()) do
    local status = rex.server(name).call("server.status")
    if status ~= nil and status.host_id == host_id then
      local account = must(rex.call("server.whoami")).account
      for _, box in ipairs(dev_boxes) do
        if box.user == account then return box end
      end
      error("no dev box in init.lua runs as " .. account .. " (server " .. name .. ")", 0)
    end
  end
  return nil
end

rex.action({
  name = "open_in_zed",
  title = "Open in Zed",
  description = "Open the focused terminal's directory in Zed, over SSH for a session on a dev box.",
  run = function(ctx)
    -- The foreground process's directory, because the terminal's own pwd is
    -- only known when the shell reports it.
    local p = must(rex.block.call("com.superlogical.terminal", "process", { block_id = ctx.block_id }))
    local target = (p.foreground and p.foreground.cwd) or (p.child and p.child.cwd)
    if target == nil then error("the terminal's working directory is unknown", 0) end

    local box = session_box()
    if box ~= nil then target = "ssh://" .. box.user .. "@" .. box.host .. target end

    local r = must(rex.exec({ "zed", target }, { timeout = 10 }))
    if not r.ok then error(r.stderr, 0) end
    return { opened = target }
  end,
})
