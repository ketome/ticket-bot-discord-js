const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  ChannelType,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { REST } = require('@discordjs/rest');
const { Routes } = require('discord-api-types/v10');
require('dotenv').config();

// ============================================================
//                    CLIENT SETUP
// ============================================================

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.MessageContent,
  ],
});

// In-memory storage (replace with a DB like MongoDB in production)
const tickets = new Map();    // channelId -> ticketData
const userTickets = new Map(); // userId -> channelId

// ============================================================
//                   SLASH COMMANDS LIST
// ============================================================

const commands = [
  {
    name: 'ticket',
    description: '🎫 Open a new support ticket',
    options: [
      {
        name: 'reason',
        type: 3,
        description: 'Reason for opening a ticket',
        required: true,
      },
    ],
  },
  {
    name: 'close',
    description: '🔒 Close the current ticket',
    options: [
      {
        name: 'reason',
        type: 3,
        description: 'Reason for closing',
        required: false,
      },
    ],
  },
  {
    name: 'add',
    description: '➕ Add a member to the ticket',
    options: [
      {
        name: 'member',
        type: 6,
        description: 'The member to add',
        required: true,
      },
    ],
  },
  {
    name: 'remove',
    description: '➖ Remove a member from the ticket',
    options: [
      {
        name: 'member',
        type: 6,
        description: 'The member to remove',
        required: true,
      },
    ],
  },
  {
    name: 'claim',
    description: '🙋 Claim this ticket (staff only)',
  },
  {
    name: 'unclaim',
    description: '🔄 Unclaim this ticket',
  },
  {
    name: 'rename',
    description: '✏️ Rename the current ticket channel',
    options: [
      {
        name: 'name',
        type: 3,
        description: 'New channel name',
        required: true,
      },
    ],
  },
  {
    name: 'priority',
    description: '⚡ Set the priority of this ticket',
    options: [
      {
        name: 'level',
        type: 3,
        description: 'Priority level',
        required: true,
        choices: [
          { name: '🔴 High', value: 'high' },
          { name: '🟡 Medium', value: 'medium' },
          { name: '🟢 Low', value: 'low' },
        ],
      },
    ],
  },
  {
    name: 'ticketinfo',
    description: '📊 Show information about the current ticket',
  },
  {
    name: 'panel',
    description: '📋 Send the ticket panel (admins only)',
    options: [
      {
        name: 'title',
        type: 3,
        description: 'Panel title',
        required: false,
      },
    ],
  },
];

// ============================================================
//                  REGISTER COMMANDS
// ============================================================

const rest = new REST({ version: '10' }).setToken(process.env.BOT_TOKEN);

async function registerCommands() {
  try {
    console.log('⏳ Registering slash commands...');
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), {
      body: commands,
    });
    console.log('✅ Slash commands registered successfully!');
  } catch (err) {
    console.error('❌ Failed to register commands:', err);
  }
}

// ============================================================
//                  EMBED HELPERS
// ============================================================

function successEmbed(msg) {
  return new EmbedBuilder()
    .setColor('#57F287')
    .setDescription(`✅  ${msg}`)
    .setTimestamp();
}

function errorEmbed(msg) {
  return new EmbedBuilder()
    .setColor('#ED4245')
    .setDescription(`❌  ${msg}`)
    .setTimestamp();
}

function infoEmbed(title, msg) {
  return new EmbedBuilder()
    .setColor('#5865F2')
    .setTitle(title)
    .setDescription(msg)
    .setTimestamp();
}

const priorityLabel = { high: '🔴 High', medium: '🟡 Medium', low: '🟢 Low' };
const priorityColor = { high: '#ED4245', medium: '#FEE75C', low: '#57F287' };

// ============================================================
//                   TICKET HELPERS
// ============================================================

function isTicketChannel(channelId) {
  return tickets.has(channelId);
}

async function closeTicket(channel, closer, reason, guild) {
  const ticket = tickets.get(channel.id);
  if (!ticket) return;

  ticket.status = 'closed';
  ticket.closedAt = Date.now();
  ticket.closedBy = closer.id;

  const embed = new EmbedBuilder()
    .setTitle('🔒 Ticket Closed')
    .setColor('#ED4245')
    .addFields(
      { name: '👤 Opened By', value: `<@${ticket.owner}>`, inline: true },
      { name: '🔒 Closed By', value: `${closer}`, inline: true },
      { name: '📝 Close Reason', value: reason || 'No reason provided' },
      {
        name: '⏱️ Duration',
        value: `<t:${Math.floor(ticket.createdAt / 1000)}:R>`,
        inline: true,
      },
    )
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('reopen_ticket')
      .setLabel('🔓 Reopen')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('delete_ticket')
      .setLabel('🗑️ Delete')
      .setStyle(ButtonStyle.Danger),
  );

  await channel.send({ embeds: [embed], components: [row] });

  // Remove user view access
  const owner = await guild.members.fetch(ticket.owner).catch(() => null);
  if (owner) {
    await channel.permissionOverwrites.edit(owner.id, {
      ViewChannel: false,
    });
  }

  userTickets.delete(ticket.owner);
}

// ============================================================
//                   BOT READY EVENT
// ============================================================

client.once('ready', async () => {
  console.log(`✅ Logged in as ${client.user.tag}`);
  client.user.setActivity('🎫 /ticket | Support Bot', { type: 3 });
  await registerCommands();
});

// ============================================================
//               INTERACTION HANDLER
// ============================================================

client.on('interactionCreate', async (interaction) => {
  const { guild, user, channel } = interaction;

  // ──────────────────────────────────────────────────────────
  //  SLASH COMMANDS
  // ──────────────────────────────────────────────────────────
  if (interaction.isChatInputCommand()) {
    const { commandName } = interaction;

    // ── /ticket ──────────────────────────────────────────────
    if (commandName === 'ticket') {
      const reason = interaction.options.getString('reason');

      if (userTickets.has(user.id)) {
        const existing = guild.channels.cache.get(userTickets.get(user.id));
        if (existing) {
          return interaction.reply({
            embeds: [errorEmbed(`You already have an open ticket! ${existing}`)],
            ephemeral: true,
          });
        }
        userTickets.delete(user.id);
      }

      await interaction.deferReply({ ephemeral: true });

      try {
        let category = guild.channels.cache.find(
          (c) => c.name === '🎫 Tickets' && c.type === ChannelType.GuildCategory,
        );
        if (!category) {
          category = await guild.channels.create({
            name: '🎫 Tickets',
            type: ChannelType.GuildCategory,
          });
        }

        const ticketChannel = await guild.channels.create({
          name: `ticket-${user.username}`,
          type: ChannelType.GuildText,
          parent: category.id,
          topic: `Ticket by ${user.tag} | Reason: ${reason}`,
          permissionOverwrites: [
            { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
            {
              id: user.id,
              allow: [
                PermissionFlagsBits.ViewChannel,
                PermissionFlagsBits.SendMessages,
                PermissionFlagsBits.ReadMessageHistory,
                PermissionFlagsBits.AttachFiles,
              ],
            },
          ],
        });

        const ticketData = {
          owner: user.id,
          reason,
          createdAt: Date.now(),
          claimed: null,
          priority: 'medium',
          status: 'open',
          members: [],
        };

        tickets.set(ticketChannel.id, ticketData);
        userTickets.set(user.id, ticketChannel.id);

        const embed = new EmbedBuilder()
          .setTitle('🎫 Support Ticket Opened')
          .setDescription(
            `Welcome ${user}!\nA member of our support team will assist you shortly.\nPlease describe your issue in detail below.`,
          )
          .addFields(
            { name: '👤 Ticket Owner', value: `${user}`, inline: true },
            {
              name: '📅 Opened',
              value: `<t:${Math.floor(Date.now() / 1000)}:R>`,
              inline: true,
            },
            { name: '⚡ Priority', value: '🟡 Medium', inline: true },
            { name: '📝 Reason', value: reason },
          )
          .setColor('#5865F2')
          .setThumbnail(user.displayAvatarURL({ dynamic: true }))
          .setFooter({
            text: `Ticket System • ${guild.name}`,
            iconURL: guild.iconURL(),
          })
          .setTimestamp();

        const actionRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('close_ticket')
            .setLabel('🔒 Close')
            .setStyle(ButtonStyle.Danger),
          new ButtonBuilder()
            .setCustomId('claim_ticket')
            .setLabel('🙋 Claim')
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId('transcript_ticket')
            .setLabel('📜 Transcript')
            .setStyle(ButtonStyle.Secondary),
        );

        const priorityRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('priority_high')
            .setLabel('🔴 High')
            .setStyle(ButtonStyle.Danger),
          new ButtonBuilder()
            .setCustomId('priority_medium')
            .setLabel('🟡 Medium')
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setCustomId('priority_low')
            .setLabel('🟢 Low')
            .setStyle(ButtonStyle.Success),
        );

        await ticketChannel.send({
          content: `${user} | Welcome to your ticket!`,
          embeds: [embed],
          components: [actionRow, priorityRow],
        });

        await interaction.editReply({
          embeds: [successEmbed(`Your ticket has been opened! ${ticketChannel}`)],
        });
      } catch (err) {
        console.error(err);
        await interaction.editReply({
          embeds: [errorEmbed('An error occurred while creating your ticket.')],
        });
      }
    }

    // ── /close ───────────────────────────────────────────────
    else if (commandName === 'close') {
      if (!isTicketChannel(channel.id)) {
        return interaction.reply({
          embeds: [errorEmbed('This command can only be used inside a ticket channel!')],
          ephemeral: true,
        });
      }
      const reason = interaction.options.getString('reason') || 'No reason provided';
      await interaction.reply({ embeds: [infoEmbed('🔒 Closing Ticket...', `Closed by ${user} — ${reason}`)] });
      await closeTicket(channel, user, reason, guild);
    }

    // ── /add ─────────────────────────────────────────────────
    else if (commandName === 'add') {
      if (!isTicketChannel(channel.id)) {
        return interaction.reply({
          embeds: [errorEmbed('This command can only be used inside a ticket channel!')],
          ephemeral: true,
        });
      }
      const member = interaction.options.getMember('member');
      await channel.permissionOverwrites.edit(member.id, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
      });
      tickets.get(channel.id).members.push(member.id);
      await interaction.reply({
        embeds: [successEmbed(`${member} has been added to the ticket!`)],
      });
    }

    // ── /remove ──────────────────────────────────────────────
    else if (commandName === 'remove') {
      if (!isTicketChannel(channel.id)) {
        return interaction.reply({
          embeds: [errorEmbed('This command can only be used inside a ticket channel!')],
          ephemeral: true,
        });
      }
      const member = interaction.options.getMember('member');
      const ticket = tickets.get(channel.id);
      if (member.id === ticket.owner) {
        return interaction.reply({
          embeds: [errorEmbed('You cannot remove the ticket owner!')],
          ephemeral: true,
        });
      }
      await channel.permissionOverwrites.edit(member.id, { ViewChannel: false });
      ticket.members = ticket.members.filter((id) => id !== member.id);
      await interaction.reply({
        embeds: [successEmbed(`${member} has been removed from the ticket.`)],
      });
    }

    // ── /claim ───────────────────────────────────────────────
    else if (commandName === 'claim') {
      if (!isTicketChannel(channel.id)) {
        return interaction.reply({
          embeds: [errorEmbed('This command can only be used inside a ticket channel!')],
          ephemeral: true,
        });
      }
      const ticket = tickets.get(channel.id);
      if (ticket.claimed) {
        return interaction.reply({
          embeds: [errorEmbed(`This ticket is already claimed by <@${ticket.claimed}>!`)],
          ephemeral: true,
        });
      }
      ticket.claimed = user.id;
      const embed = new EmbedBuilder()
        .setColor('#57F287')
        .setTitle('🙋 Ticket Claimed')
        .setDescription(`${user} has claimed this ticket and will assist you!`)
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    }

    // ── /unclaim ─────────────────────────────────────────────
    else if (commandName === 'unclaim') {
      if (!isTicketChannel(channel.id)) {
        return interaction.reply({
          embeds: [errorEmbed('This command can only be used inside a ticket channel!')],
          ephemeral: true,
        });
      }
      const ticket = tickets.get(channel.id);
      if (!ticket.claimed) {
        return interaction.reply({
          embeds: [errorEmbed('This ticket has not been claimed yet!')],
          ephemeral: true,
        });
      }
      ticket.claimed = null;
      await interaction.reply({
        embeds: [infoEmbed('🔄 Ticket Unclaimed', `${user} has unclaimed this ticket.`)],
      });
    }

    // ── /rename ──────────────────────────────────────────────
    else if (commandName === 'rename') {
      if (!isTicketChannel(channel.id)) {
        return interaction.reply({
          embeds: [errorEmbed('This command can only be used inside a ticket channel!')],
          ephemeral: true,
        });
      }
      const newName = interaction.options.getString('name').toLowerCase().replace(/\s+/g, '-');
      await channel.setName(`ticket-${newName}`);
      await interaction.reply({
        embeds: [successEmbed(`Ticket renamed to **ticket-${newName}**`)],
      });
    }

    // ── /priority ────────────────────────────────────────────
    else if (commandName === 'priority') {
      if (!isTicketChannel(channel.id)) {
        return interaction.reply({
          embeds: [errorEmbed('This command can only be used inside a ticket channel!')],
          ephemeral: true,
        });
      }
      const level = interaction.options.getString('level');
      const ticket = tickets.get(channel.id);
      ticket.priority = level;
      const embed = new EmbedBuilder()
        .setColor(priorityColor[level])
        .setTitle('⚡ Priority Updated')
        .setDescription(`Ticket priority has been set to **${priorityLabel[level]}** by ${user}`)
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    }

    // ── /ticketinfo ──────────────────────────────────────────
    else if (commandName === 'ticketinfo') {
      if (!isTicketChannel(channel.id)) {
        return interaction.reply({
          embeds: [errorEmbed('This command can only be used inside a ticket channel!')],
          ephemeral: true,
        });
      }
      const ticket = tickets.get(channel.id);
      const embed = new EmbedBuilder()
        .setTitle('📊 Ticket Information')
        .setColor('#5865F2')
        .addFields(
          { name: '👤 Owner', value: `<@${ticket.owner}>`, inline: true },
          { name: '📌 Status', value: ticket.status === 'open' ? '🟢 Open' : '🔴 Closed', inline: true },
          { name: '⚡ Priority', value: priorityLabel[ticket.priority], inline: true },
          { name: '🙋 Claimed By', value: ticket.claimed ? `<@${ticket.claimed}>` : 'Unclaimed', inline: true },
          { name: '📅 Opened', value: `<t:${Math.floor(ticket.createdAt / 1000)}:F>`, inline: true },
          { name: '👥 Members', value: ticket.members.length > 0 ? ticket.members.map((id) => `<@${id}>`).join(', ') : 'None', inline: false },
          { name: '📝 Reason', value: ticket.reason },
        )
        .setFooter({ text: `Ticket System • ${guild.name}`, iconURL: guild.iconURL() })
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    }

    // ── /panel ───────────────────────────────────────────────
    else if (commandName === 'panel') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
        return interaction.reply({
          embeds: [errorEmbed('Only administrators can use this command!')],
          ephemeral: true,
        });
      }
      const title = interaction.options.getString('title') || `${guild.name} Support`;
      const panelEmbed = new EmbedBuilder()
        .setTitle(`🎫 ${title}`)
        .setDescription(
          '**Need help? Open a support ticket!**\n\n' +
          '> 📩 Click the button below to open a ticket\n' +
          '> 👥 A staff member will assist you shortly\n' +
          '> ⚡ Please describe your issue clearly\n\n' +
          '**Available Categories:**\n' +
          '🔧 General Support\n' +
          '💰 Billing & Payments\n' +
          '🐛 Bug Reports\n' +
          '🤝 Partnerships',
        )
        .setColor('#5865F2')
        .setImage('https://i.imgur.com/AfFp7pu.png')
        .setThumbnail(guild.iconURL({ dynamic: true }))
        .setFooter({ text: `${guild.name} • Support System`, iconURL: guild.iconURL() })
        .setTimestamp();

      const panelRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('open_ticket_panel')
          .setLabel('📩 Open a Ticket')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId('faq_button')
          .setLabel('❓ FAQ')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setURL('https://discord.com/invite/example')
          .setLabel('🌐 Website')
          .setStyle(ButtonStyle.Link),
      );

      await interaction.reply({ content: '✅ Panel sent!', ephemeral: true });
      await channel.send({ embeds: [panelEmbed], components: [panelRow] });
    }
  }

  // ──────────────────────────────────────────────────────────
  //  BUTTON INTERACTIONS
  // ──────────────────────────────────────────────────────────
  if (interaction.isButton()) {
    const { customId } = interaction;

    // Open ticket from panel button
    if (customId === 'open_ticket_panel') {
      const modal = new ModalBuilder()
        .setCustomId('ticket_modal')
        .setTitle('📩 Open a Support Ticket');
      const reasonInput = new TextInputBuilder()
        .setCustomId('ticket_reason')
        .setLabel('Reason for opening a ticket')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('Please describe your issue in detail...')
        .setMinLength(10)
        .setMaxLength(500)
        .setRequired(true);
      modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
      return interaction.showModal(modal);
    }

    // FAQ button
    if (customId === 'faq_button') {
      const faqEmbed = new EmbedBuilder()
        .setTitle('❓ Frequently Asked Questions')
        .setColor('#FEE75C')
        .setDescription(
          '**Q: How long until I get a response?**\n> Usually within 24 hours.\n\n' +
          '**Q: Can I reopen a closed ticket?**\n> Yes! Click 🔓 Reopen in the closed ticket.\n\n' +
          '**Q: Can I add friends to my ticket?**\n> Use `/add @member` inside your ticket.\n\n' +
          '**Q: What if my issue is urgent?**\n> Set priority to 🔴 High using `/priority`.',
        )
        .setTimestamp();
      return interaction.reply({ embeds: [faqEmbed], ephemeral: true });
    }

    // Close ticket button
    if (customId === 'close_ticket') {
      if (!isTicketChannel(channel.id)) return;
      await interaction.reply({
        embeds: [infoEmbed('🔒 Closing Ticket...', `Closed by ${user}`)],
      });
      await closeTicket(channel, user, 'Closed via button', guild);
    }

    // Claim ticket button
    if (customId === 'claim_ticket') {
      if (!isTicketChannel(channel.id)) return;
      const ticket = tickets.get(channel.id);
      if (ticket.claimed) {
        return interaction.reply({
          embeds: [errorEmbed(`This ticket is already claimed by <@${ticket.claimed}>!`)],
          ephemeral: true,
        });
      }
      ticket.claimed = user.id;
      const embed = new EmbedBuilder()
        .setColor('#57F287')
        .setTitle('🙋 Ticket Claimed')
        .setDescription(`${user} has claimed this ticket and will assist you shortly!`)
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    }

    // Transcript button
    if (customId === 'transcript_ticket') {
      if (!isTicketChannel(channel.id)) return;
      await interaction.deferReply({ ephemeral: true });
      const messages = await channel.messages.fetch({ limit: 100 });
      const transcript = messages
        .reverse()
        .map((m) => `[${new Date(m.createdTimestamp).toUTCString()}] ${m.author.tag}: ${m.content}`)
        .join('\n');

      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle('📜 Ticket Transcript')
        .setDescription(`\`\`\`\n${transcript.slice(0, 3900) || 'No messages found.'}\n\`\`\``)
        .setFooter({ text: `Last 100 messages • ${channel.name}` })
        .setTimestamp();
      await interaction.editReply({ embeds: [embed] });
    }

    // Priority buttons
    if (['priority_high', 'priority_medium', 'priority_low'].includes(customId)) {
      if (!isTicketChannel(channel.id)) return;
      const level = customId.split('_')[1];
      const ticket = tickets.get(channel.id);
      ticket.priority = level;
      const embed = new EmbedBuilder()
        .setColor(priorityColor[level])
        .setTitle('⚡ Priority Updated')
        .setDescription(`Priority set to **${priorityLabel[level]}** by ${user}`)
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    }

    // Reopen ticket button
    if (customId === 'reopen_ticket') {
      const ticket = tickets.get(channel.id);
      if (!ticket) return;
      ticket.status = 'open';
      const owner = await guild.members.fetch(ticket.owner).catch(() => null);
      if (owner) {
        await channel.permissionOverwrites.edit(owner.id, {
          ViewChannel: true,
          SendMessages: true,
          ReadMessageHistory: true,
        });
      }
      userTickets.set(ticket.owner, channel.id);
      const embed = new EmbedBuilder()
        .setColor('#57F287')
        .setTitle('🔓 Ticket Reopened')
        .setDescription(`This ticket has been reopened by ${user}.`)
        .setTimestamp();
      await interaction.reply({ embeds: [embed] });
    }

    // Delete ticket button
    if (customId === 'delete_ticket') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply({
          embeds: [errorEmbed('You need Manage Channels permission to delete a ticket!')],
          ephemeral: true,
        });
      }
      await interaction.reply({ embeds: [infoEmbed('🗑️ Deleting...', 'This ticket will be deleted in 5 seconds.')] });
      tickets.delete(channel.id);
      setTimeout(() => channel.delete().catch(() => {}), 5000);
    }
  }

  // ──────────────────────────────────────────────────────────
  //  MODAL SUBMIT (from panel open button)
  // ──────────────────────────────────────────────────────────
  if (interaction.isModalSubmit() && interaction.customId === 'ticket_modal') {
    const reason = interaction.fields.getTextInputValue('ticket_reason');

    if (userTickets.has(user.id)) {
      const existing = guild.channels.cache.get(userTickets.get(user.id));
      if (existing) {
        return interaction.reply({
          embeds: [errorEmbed(`You already have an open ticket! ${existing}`)],
          ephemeral: true,
        });
      }
      userTickets.delete(user.id);
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      let category = guild.channels.cache.find(
        (c) => c.name === '🎫 Tickets' && c.type === ChannelType.GuildCategory,
      );
      if (!category) {
        category = await guild.channels.create({ name: '🎫 Tickets', type: ChannelType.GuildCategory });
      }

      const ticketChannel = await guild.channels.create({
        name: `ticket-${user.username}`,
        type: ChannelType.GuildText,
        parent: category.id,
        topic: `Ticket by ${user.tag} | Reason: ${reason}`,
        permissionOverwrites: [
          { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
          {
            id: user.id,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.AttachFiles,
            ],
          },
        ],
      });

      const ticketData = { owner: user.id, reason, createdAt: Date.now(), claimed: null, priority: 'medium', status: 'open', members: [] };
      tickets.set(ticketChannel.id, ticketData);
      userTickets.set(user.id, ticketChannel.id);

      const embed = new EmbedBuilder()
        .setTitle('🎫 Support Ticket Opened')
        .setDescription(`Welcome ${user}!\nOur support team will assist you shortly.\nPlease provide more details about your issue.`)
        .addFields(
          { name: '👤 Ticket Owner', value: `${user}`, inline: true },
          { name: '📅 Opened', value: `<t:${Math.floor(Date.now() / 1000)}:R>`, inline: true },
          { name: '⚡ Priority', value: '🟡 Medium', inline: true },
          { name: '📝 Reason', value: reason },
        )
        .setColor('#5865F2')
        .setThumbnail(user.displayAvatarURL({ dynamic: true }))
        .setFooter({ text: `Ticket System • ${guild.name}`, iconURL: guild.iconURL() })
        .setTimestamp();

      const actionRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('close_ticket').setLabel('🔒 Close').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('claim_ticket').setLabel('🙋 Claim').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('transcript_ticket').setLabel('📜 Transcript').setStyle(ButtonStyle.Secondary),
      );
      const priorityRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('priority_high').setLabel('🔴 High').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('priority_medium').setLabel('🟡 Medium').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('priority_low').setLabel('🟢 Low').setStyle(ButtonStyle.Success),
      );

      await ticketChannel.send({ content: `${user} | Welcome to your ticket!`, embeds: [embed], components: [actionRow, priorityRow] });
      await interaction.editReply({ embeds: [successEmbed(`Ticket opened! ${ticketChannel}`)] });
    } catch (err) {
      console.error(err);
      await interaction.editReply({ embeds: [errorEmbed('An error occurred while creating your ticket.')] });
    }
  }
});

// ============================================================
//                    LOGIN
// ============================================================

client.login(process.env.BOT_TOKEN);
