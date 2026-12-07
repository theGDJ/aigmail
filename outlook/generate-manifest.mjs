import { writeFileSync } from 'node:fs';

const input = process.argv[2];
if (!input) { console.error('Usage: node outlook/generate-manifest.mjs https://your-app.example [output.xml]'); process.exit(1); }
let url;
try { url = new URL(input); } catch { console.error('Expected an HTTPS origin, e.g. https://your-app.example'); process.exit(1); }
if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
  console.error('Supply an HTTPS origin only, without a path, credentials, query, or fragment.'); process.exit(1);
}
const origin = url.origin.replace(/&/g, '&amp;');
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<OfficeApp xmlns="http://schemas.microsoft.com/office/appforoffice/1.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bt="http://schemas.microsoft.com/office/officeappbasictypes/1.0" xmlns:mailappor="http://schemas.microsoft.com/office/mailappversionoverrides" xsi:type="MailApp">
  <Id>ec3da616-e12a-4fde-86be-a4517ac3c457</Id>
  <Version>1.0.0.0</Version>
  <ProviderName>AI Mail Summarizer</ProviderName>
  <DefaultLocale>en-US</DefaultLocale>
  <DisplayName DefaultValue="AI Mail Summarizer"/>
  <Description DefaultValue="Summarize an Outlook message and draft a reply."/>
  <IconUrl DefaultValue="${origin}/outlook/icon-64.png"/>
  <HighResolutionIconUrl DefaultValue="${origin}/outlook/icon-128.png"/>
  <SupportUrl DefaultValue="${origin}/"/>
  <AppDomains><AppDomain>${origin}</AppDomain></AppDomains>
  <Hosts><Host Name="Mailbox"/></Hosts>
  <Requirements><Sets><Set Name="Mailbox" MinVersion="1.3"/></Sets></Requirements>
  <FormSettings><Form xsi:type="ItemRead"><DesktopSettings><SourceLocation DefaultValue="${origin}/outlook"/><RequestedHeight>450</RequestedHeight></DesktopSettings></Form></FormSettings>
  <Permissions>ReadItem</Permissions>
  <Rule xsi:type="RuleCollection" Mode="Or"><Rule xsi:type="ItemIs" ItemType="Message" FormType="Read"/></Rule>
  <DisableEntityHighlighting>false</DisableEntityHighlighting>
  <VersionOverrides xmlns="http://schemas.microsoft.com/office/mailappversionoverrides" xsi:type="VersionOverridesV1_0">
    <Requirements><bt:Sets DefaultMinVersion="1.3"><bt:Set Name="Mailbox"/></bt:Sets></Requirements>
    <Hosts><Host xsi:type="MailHost"><DesktopFormFactor>
      <FunctionFile resid="paneUrl"/>
      <ExtensionPoint xsi:type="MessageReadCommandSurface"><OfficeTab id="TabDefault"><Group id="msgGroup">
        <Label resid="groupLabel"/>
        <Control xsi:type="Button" id="openPane"><Label resid="buttonLabel"/><Supertip><Title resid="buttonLabel"/><Description resid="buttonTip"/></Supertip>
          <Icon><bt:Image size="16" resid="icon16"/><bt:Image size="32" resid="icon32"/><bt:Image size="80" resid="icon80"/></Icon>
          <Action xsi:type="ShowTaskpane"><SourceLocation resid="paneUrl"/></Action>
        </Control>
      </Group></OfficeTab></ExtensionPoint>
    </DesktopFormFactor></Host></Hosts>
    <Resources>
      <bt:Images><bt:Image id="icon16" DefaultValue="${origin}/outlook/icon-16.png"/><bt:Image id="icon32" DefaultValue="${origin}/outlook/icon-32.png"/><bt:Image id="icon80" DefaultValue="${origin}/outlook/icon-80.png"/></bt:Images>
      <bt:Urls><bt:Url id="paneUrl" DefaultValue="${origin}/outlook"/></bt:Urls>
      <bt:ShortStrings><bt:String id="groupLabel" DefaultValue="AI Mail"/><bt:String id="buttonLabel" DefaultValue="Summarize"/></bt:ShortStrings>
      <bt:LongStrings><bt:String id="buttonTip" DefaultValue="Analyze this message and draft a reply."/></bt:LongStrings>
    </Resources>
  </VersionOverrides>
</OfficeApp>\n`;
const output = process.argv[3] || 'outlook/manifest.generated.xml';
writeFileSync(output, xml);
console.log(`Manifest written to ${output}`);
