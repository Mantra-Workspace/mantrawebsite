--[[
	Mantra session attendance
	-------------------------
	1. Put this Script in ServerScriptService.
	2. Copy it from Mantra (Trainings & attendance → In your game) so CONFIG is filled in,
	   then put your game key in GAME_KEY.
	3. Game Settings → Security → turn on "Allow HTTP Requests".

	Staff say in chat:
		/here                     check in for the session that is on now
	The host says:
		/attend name name         they were there
		/attend all               everyone on staff in this server was there
		/late name                they came late
		/absent name              they didn't come
		/excused name             they had a good reason
		/attendance               who is marked so far

	Mantra decides who may mark other people. This script only passes the command on.
]]

local CONFIG = {
	GAME_KEY = "paste-your-game-key-here",
	API_URL = "https://YOUR-PROJECT.supabase.co/rest/v1/rpc/mantra_game_attendance",
	API_KEY = "your-publishable-key",
}

local COOLDOWN = 2 -- seconds between commands, per player
local SHOW_FOR = 6 -- seconds the answer stays on screen

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local TextChatService = game:GetService("TextChatService")

local ACTIONS = {
	here = "here",
	attend = "present",
	late = "late",
	absent = "absent",
	excused = "excused",
	attendance = "list",
}

local lastUsed: { [number]: number } = {}

-- A small white card at the top of that player's screen.
local function show(player: Player, message: string)
	local gui = player:FindFirstChildOfClass("PlayerGui")
	if not gui then
		return
	end
	local old = gui:FindFirstChild("MantraAttendance")
	if old then
		old:Destroy()
	end
	local screen = Instance.new("ScreenGui")
	screen.Name = "MantraAttendance"
	screen.ResetOnSpawn = false
	screen.DisplayOrder = 50
	local label = Instance.new("TextLabel")
	label.AnchorPoint = Vector2.new(0.5, 0)
	label.Position = UDim2.new(0.5, 0, 0, 16)
	label.AutomaticSize = Enum.AutomaticSize.XY
	label.BackgroundColor3 = Color3.new(1, 1, 1)
	label.TextColor3 = Color3.fromRGB(17, 17, 17)
	label.Font = Enum.Font.GothamMedium
	label.TextSize = 16
	label.TextWrapped = true
	label.Text = message
	label.Parent = screen
	local corner = Instance.new("UICorner")
	corner.CornerRadius = UDim.new(0, 12)
	corner.Parent = label
	local padding = Instance.new("UIPadding")
	padding.PaddingTop = UDim.new(0, 12)
	padding.PaddingBottom = UDim.new(0, 12)
	padding.PaddingLeft = UDim.new(0, 18)
	padding.PaddingRight = UDim.new(0, 18)
	padding.Parent = label
	local size = Instance.new("UISizeConstraint")
	size.MaxSize = Vector2.new(460, 400)
	size.Parent = label
	screen.Parent = gui
	task.delay(SHOW_FOR, function()
		screen:Destroy()
	end)
end

local function call(player: Player, action: string, players: { { id: number, name: string } })
	local ok, response = pcall(function()
		return HttpService:RequestAsync({
			Url = CONFIG.API_URL,
			Method = "POST",
			Headers = {
				["Content-Type"] = "application/json",
				["apikey"] = CONFIG.API_KEY,
			},
			Body = HttpService:JSONEncode({
				p_key = CONFIG.GAME_KEY,
				p_caller = player.UserId,
				p_caller_name = player.Name,
				p_action = action,
				p_players = players,
			}),
		})
	end)
	if not ok or not response.Success then
		warn("[Mantra] Attendance didn't go through: " .. (ok and response.Body or tostring(response)))
		return nil
	end
	local decoded, result = pcall(HttpService.JSONDecode, HttpService, response.Body)
	return if decoded then result else nil
end

-- The start of a name is enough: "/attend ale" finds AlexRivera. Two matches count as none.
local function find(text: string): Player?
	local needle = text:lower()
	local found: Player? = nil
	for _, other in Players:GetPlayers() do
		if other.Name:lower() == needle then
			return other
		end
		if
			other.Name:lower():sub(1, #needle) == needle
			or other.DisplayName:lower():sub(1, #needle) == needle
		then
			if found then
				return nil
			end
			found = other
		end
	end
	return found
end

local function run(player: Player, command: string, rest: string)
	local action = ACTIONS[command]
	if not action then
		return
	end
	local now = os.clock()
	if now - (lastUsed[player.UserId] or -COOLDOWN) < COOLDOWN then
		return
	end
	lastUsed[player.UserId] = now

	local players = {}
	local missing = {}
	if action ~= "here" and action ~= "list" then
		if rest:lower():match("^%s*all%s*$") then
			-- Mantra skips everyone who isn't on the staff team.
			for _, other in Players:GetPlayers() do
				table.insert(players, { id = other.UserId, name = other.Name })
			end
		else
			for word in rest:gmatch("[^%s,]+") do
				local other = find(word)
				if other then
					table.insert(players, { id = other.UserId, name = other.Name })
				else
					table.insert(missing, word)
				end
			end
		end
		if #players == 0 then
			show(player, if #missing > 0
				then "Couldn't find " .. table.concat(missing, ", ") .. " in this server."
				else ("Say who: /%s name, or /%s all."):format(command, command))
			return
		end
	end

	local result = call(player, action, players)
	if not result then
		show(player, "Mantra didn't answer. Try again in a moment.")
		return
	end
	local message = tostring(result.message)
	if result.people then
		local lines = {}
		for _, person in result.people do
			table.insert(lines, ("%s: %s"):format(person.name, person.status))
		end
		message ..= "\n" .. (if #lines > 0 then table.concat(lines, "\n") else "Nobody is marked yet.")
	end
	if #missing > 0 then
		message ..= "\nCouldn't find " .. table.concat(missing, ", ") .. "."
	end
	show(player, message)
end

if TextChatService.ChatVersion == Enum.ChatVersion.TextChatService then
	for name in ACTIONS do
		local command = Instance.new("TextChatCommand")
		command.Name = "Mantra_" .. name
		command.PrimaryAlias = "/" .. name
		command.Triggered:Connect(function(source, text)
			local player = Players:GetPlayerByUserId(source.UserId)
			if player then
				run(player, name, text:match("^%S+%s*(.*)$") or "")
			end
		end)
		command.Parent = TextChatService
	end
else
	-- Games that still use the old chat.
	local function listen(player: Player)
		player.Chatted:Connect(function(text)
			local command, rest = text:match("^/(%a+)%s*(.*)$")
			if command then
				run(player, command:lower(), rest)
			end
		end)
	end
	Players.PlayerAdded:Connect(listen)
	for _, player in Players:GetPlayers() do
		listen(player)
	end
end

Players.PlayerRemoving:Connect(function(player)
	lastUsed[player.UserId] = nil
end)
