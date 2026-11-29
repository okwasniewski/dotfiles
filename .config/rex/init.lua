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

-- Dev boxes on the tailnet, reached over SSH (MagicDNS names)
rex.host({ label = "bigmac", endpoint = "ssh://bigmac@bigmac" })
rex.host({ label = "devmac", endpoint = "ssh://okwasniewski@devmac" })
