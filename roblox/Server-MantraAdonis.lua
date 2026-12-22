--[[
	Mantra × Adonis
	---------------
	Sends every Adonis admin command to your Mantra workspace, and carries out undos that your
	reviewers decide on (a declined ban gets unbanned, a declined mute gets unmuted).

	1. In your game, open Adonis_Loader → Config → Plugins.
	2. Add a ModuleScript there named exactly:  Server-MantraAdonis
	   (the "Server-" start tells Adonis to load it on the server).
	3. Paste this whole file into it, then replace the CONFIG block with the one from your
	   workspace: In-game commands → Setup (it includes your project's address).
	   Put your game key in GAME_KEY.
	4. Game Settings → Security → turn on "Allow HTTP Requests", then publish.

	Mantra decides what reaches Discord and what needs review, so you can change that on the
	dashboard without touching the game again.
]]

local CONFIG = {
	GAME_KEY = "paste-your-game-key-here",
	API_URL = "https://YOUR-PROJECT.supabase.co/rest/v1/rpc/mantra_log_adonis",
	API_KEY = "your-publishable-key",
	GROUP_ID = 0,
}

-- How often each server asks Mantra if anything needs undoing.
local UNDO_CHECK_SECONDS = 30

return function(Vargs)
	local server, service = Vargs.Server, Vargs.Service
	local HttpService = game:GetService("HttpService")
	local Players = game:GetService("Players")
	local RPC_BASE = string.gsub(CONFIG.API_URL, "mantra_log_adonis$", "")

	-- Calls a Mantra database function. Returns ok, decoded body.
	local function rpc(name, payload)
		local ok, result = pcall(function()
			return HttpService:RequestAsync({
				Url = RPC_BASE .. name,
				Method = "POST",
				Headers = {
					["Content-Type"] = "application/json",
					["apikey"] = CONFIG.API_KEY,
				},
				Body = HttpService:JSONEncode(payload),
			})
		end)
		if not ok or not result.Success then
			return false, ok and result.StatusCode or result
		end
		local decoded, body = pcall(HttpService.JSONDecode, HttpService, result.Body)
		return true, decoded and body or nil
	end

	local function rankOf(player)
		if CONFIG.GROUP_ID == 0 then
			return nil
		end
		local ok, rank = pcall(function()
			return player:GetRankInGroup(CONFIG.GROUP_ID)
		end)
		return ok and rank or nil
	end

	local function levelOf(player)
		local ok, level = pcall(function()
			return server.Admin.GetLevel(player)
		end)
		return ok and level or nil
	end

	-- Who a command was used on, from its first argument: a player in this server (by name,
	-- display name or the start of either), a user ID, or an offline username.
	local GROUP_WORDS = { all = true, others = true, everyone = true, admins = true, nonadmins = true, random = true }
	local function targetOf(moderator, args)
		local first = type(args) == "table" and args[1]
		if type(first) ~= "string" or first == "" then
			return nil, nil
		end
		first = string.split(first, ",")[1]
		local word = string.lower(first)
		if GROUP_WORDS[word] or string.sub(word, 1, 1) == "%" or string.sub(word, 1, 1) == "#" then
			return nil, nil
		end
		if word == "me" then
			return moderator.UserId, moderator.Name
		end
		local asId = tonumber(first)
		if asId and asId > 0 then
			local ok, name = pcall(function()
				return Players:GetNameFromUserIdAsync(asId)
			end)
			return asId, ok and name or nil
		end
		local prefixMatch
		for _, p in ipairs(Players:GetPlayers()) do
			local name, display = string.lower(p.Name), string.lower(p.DisplayName)
			if name == word or display == word then
				return p.UserId, p.Name
			end
			if not prefixMatch and (string.sub(name, 1, #word) == word or string.sub(display, 1, #word) == word) then
				prefixMatch = p
			end
		end
		if prefixMatch then
			return prefixMatch.UserId, prefixMatch.Name
		end
		local ok, userId = pcall(function()
			return Players:GetUserIdFromNameAsync(first)
		end)
		return ok and userId or nil, first
	end

	local function send(player, command, argList, message)
		if typeof(player) ~= "Instance" or not player:IsA("Player") then
			return -- commands run by the server itself
		end
		task.spawn(function()
			local targetId, targetName = targetOf(player, argList)
			local args
			if type(argList) == "table" then
				local parts = {}
				for _, a in ipairs(argList) do
					table.insert(parts, tostring(a))
				end
				args = table.concat(parts, " ")
			end
			local payload = {
				p_key = CONFIG.GAME_KEY,
				p_user_id = player.UserId,
				p_username = player.Name,
				p_rank = rankOf(player),
				p_admin_level = levelOf(player),
				p_command = tostring(command or "?"),
				p_args = args,
				p_message = message,
				p_server = game.JobId,
				p_place = game.PlaceId,
				p_target_id = targetId,
				p_target_name = targetName,
			}
			for attempt = 1, 3 do
				local ok, err = rpc("mantra_log_adonis", payload)
				if ok then
					return
				end
				if attempt == 3 then
					warn("[Mantra] Could not log an Adonis command:", err)
				end
				task.wait(attempt * 2)
			end
		end)
	end

	-- The command's main name, like "kick", from Adonis's command table.
	local function nameOf(data)
		local cmd = data.Command
		if type(cmd) == "table" and type(cmd.Commands) == "table" and cmd.Commands[1] then
			return string.lower(cmd.Commands[1])
		end
		if type(data.Matched) == "string" then
			return string.lower((string.gsub(data.Matched, "^%p+", "")))
		end
		return "?"
	end

	if service.Events and service.Events.CommandRan then
		-- Current Adonis: fires once for every command that runs.
		service.Events.CommandRan:Connect(function(player, data)
			if type(data) ~= "table" then
				return
			end
			send(player, nameOf(data), data.Args, data.Message)
		end)
	elseif server.Logs and server.Logs.AddLog then
		-- Older Adonis: catch entries as they're written to its own command log.
		local addLog = server.Logs.AddLog
		server.Logs.AddLog = function(tab, log, ...)
			local result = addLog(tab, log, ...)
			pcall(function()
				local isCommands = tab == "Commands" or tab == server.Logs.Commands
				if isCommands and type(log) == "table" and log.Player then
					local text = tostring(log.Text or "")
					local command = string.match(text, "^%p*(%S+)") or "?"
					local rest = string.match(text, "^%S+%s+(.+)$")
					send(log.Player, string.lower(command), rest and string.split(rest, " ") or {}, text)
				end
			end)
			return result
		end
	else
		warn("[Mantra] This Adonis version has no command event, so commands won't be logged.")
	end

	------------------------------------------------------------------ undos from reviews

	-- Commands that undo each kind of punishment, tried in order.
	local UNDO = {
		unban = function(original)
			if original == "timeban" or original == "tempban" then
				return { "untimeban", "unban" }
			elseif original == "gameban" then
				return { "ungameban", "unban" }
			end
			return { "unban", "untimeban" }
		end,
		unmute = function()
			return { "unmute" }
		end,
		unjail = function()
			return { "unjail" }
		end,
	}

	-- Runs an Adonis command line with full access, as the server. Different Adonis versions
	-- expose this differently, so try the known ways and report which one worked.
	local function runAsServer(line)
		local prefix = (server.Settings and server.Settings.Prefix) or ":"
		local text = prefix .. line
		local fake
		if server.Functions and server.Functions.GetFakePlayer then
			local ok, p = pcall(server.Functions.GetFakePlayer, {
				Name = "Mantra",
				DisplayName = "Mantra",
				UserId = -1,
				AdminLevel = 900,
			})
			fake = ok and p or nil
		end
		if fake and server.Process and server.Process.Command then
			local ok, err = pcall(server.Process.Command, fake, text, { Check = false, DontLog = true })
			if ok then
				return true, "Ran " .. text
			end
			return false, tostring(err)
		end
		return false, "This Adonis version can't run commands from plugins"
	end

	local function undo(action)
		local name = action.username
		if (not name or name == "") and action.user_id then
			local ok, n = pcall(function()
				return Players:GetNameFromUserIdAsync(action.user_id)
			end)
			name = ok and n or nil
		end
		-- The name goes into an admin command that runs with full access, so it has to be a plain
		-- Roblox username. Look it up by ID if what came back is anything else.
		if name and not string.match(name, "^[%w_]+$") then
			local ok, n = pcall(function()
				return Players:GetNameFromUserIdAsync(action.user_id)
			end)
			name = ok and type(n) == "string" and string.match(n, "^[%w_]+$") or nil
		end
		if not name then
			return false, "Couldn't work out the player's name"
		end
		local candidates = (UNDO[action.kind] or function()
			return {}
		end)(action.command)
		local lastError = "Nothing to run"
		for _, command in ipairs(candidates) do
			local ok, result = runAsServer(command .. " " .. name)
			if ok then
				return true, result
			end
			lastError = result
		end
		return false, lastError
	end

	task.spawn(function()
		while true do
			task.wait(UNDO_CHECK_SECONDS + math.random(0, 5))
			local ok, actions = rpc("mantra_pull_game_actions", { p_key = CONFIG.GAME_KEY })
			if ok and type(actions) == "table" then
				for _, action in ipairs(actions) do
					local done, result = undo(action)
					rpc("mantra_finish_game_action", {
						p_key = CONFIG.GAME_KEY,
						p_id = action.id,
						p_ok = done,
						p_result = tostring(result):sub(1, 300),
					})
				end
			end
		end
	end)
end
